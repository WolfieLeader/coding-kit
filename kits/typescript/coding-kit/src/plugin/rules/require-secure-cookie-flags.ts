import {
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  hasSpreadElement,
  importedName,
  isAstNode,
  nameOf,
  resolveConstExpr,
  resolveStaticBoolean,
  resolveStaticString,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const COOKIE_SETTERS = new Set(["setCookie", "setSignedCookie", "cookie"]);
// Effect's `Cookies` and `HttpServerResponse` modules: where each call takes its cookie options.
const EFFECT_COOKIE_MODULES = new Set(["Cookies", "HttpServerResponse"]);
const EFFECT_MAKE_COOKIE = new Set(["makeCookie", "makeCookieUnsafe"]);
const EFFECT_SET_COOKIE = new Set(["set", "setUnsafe", "setCookie", "setCookieUnsafe"]);
const EFFECT_SET_COOKIES = new Set(["setAll", "setAllUnsafe", "setCookies", "setCookiesUnsafe"]);
// `Cookies.setCookie` and `setAllCookie` store a finished Cookie, whose flags came from `makeCookie`.
const EFFECT_STORE_COOKIE = new Set(["setCookie", "setAllCookie"]);
/** A cookie that signs someone in, by its name: `session`, `__Host-sid`, `connect.sid`, `auth-token`, `remember_me`. */
const SIGNS_IN = /sess|(?:^|[^a-z])sid(?:$|[^a-z])|auth|token|jwt|api_?-?key|remember|refresh/i;
const CSRF = /[cx]srf/i;

/** What a visitor chose, by the cookie's name: `theme`, `preferred_team`, `sidebar:state`. */
const PREFERENCE = /prefer|theme|locale|(?:^|[^a-z])lang(?:$|[^a-z])|language|currency|time_?zone|sidebar|layout/i;

/**
 * `locale=en`: a text that the code wrote, or a visitor's choice, under a name that signs nobody in. There is nothing
 * in it to steal.
 */
function holdsNoSecret(value: string | undefined, names: readonly string[]): boolean {
  const isHarmless = value !== undefined || names.some((name) => PREFERENCE.test(name));
  return isHarmless && !names.some((name) => SIGNS_IN.test(name) || CSRF.test(name));
}

const HEADER_SETTERS = new Set(["set", "append", "header", "setHeader"]);
// Astro's `Astro.cookies` and the `cookies` of an endpoint, middleware or Action context set no flags by default.
const ASTRO_COOKIE_OWNERS = new Set(["Astro", "context", "ctx"]);
const RESPONSE_NAMES = new Set(["res", "response"]);

function isInvalidSameSite(node: AstNode | null | undefined, context: RuleContext): boolean {
  const boolVal = resolveStaticBoolean(node, context);
  if (boolVal === false) return true;
  const strVal = resolveStaticString(node, context);
  if (strVal !== undefined) {
    const lower = strVal.trim().toLowerCase();
    return lower !== "lax" && lower !== "strict" && lower !== "none";
  }
  return false;
}

interface CookieFlags {
  /** The last value of each option, also from the objects of this file that are spread into it. */
  readonly values: ReadonlyMap<string, AstNode>;
  /** Another file, or the running app, adds options that nobody sees here. */
  readonly hasUnseen: boolean;
}

/** They write into the object that they get first. */
const WRITES_INTO = /^(?:assign|default|define|extend|merge)/;

/** `base.httpOnly = true` and `Object.assign(base, flags)`, on a line of its own. */
function isChangedLater(name: AstNode | null | undefined, context: RuleContext): boolean {
  const variable = name?.type === "Identifier" ? findVariable(name, context) : undefined;
  return (variable?.references ?? []).some(({ identifier }) => {
    const { parent } = identifier;
    if (parent?.type === "CallExpression") {
      return parent.arguments?.[0] === identifier && WRITES_INTO.test(nameOf(parent.callee) ?? "");
    }
    return parent?.type === "MemberExpression" && parent.parent?.type === "AssignmentExpression";
  });
}

/** What `{ ...base, secure: true }` holds. */
function readFlags(options: AstNode, context: RuleContext, depth = 0): CookieFlags {
  const values = new Map<string, AstNode>();
  let hasUnseen = false;
  for (const { type, argument, key, computed, value } of options.properties ?? []) {
    if (type !== "SpreadElement") {
      const name = getPropertyName(key, computed);
      if (name !== undefined && isAstNode(value)) values.set(name, value);
      continue;
    }
    const spread = resolveConstExpr(argument, context);
    // `const base = { ...base }` leads back to itself.
    if (spread?.type !== "ObjectExpression" || depth > 4 || isChangedLater(unwrapExpression(argument), context)) {
      hasUnseen = true;
      continue;
    }
    const inner = readFlags(spread, context, depth + 1);
    hasUnseen ||= inner.hasUnseen;
    for (const [name, given] of inner.values) values.set(name, given);
  }
  return { values, hasUnseen };
}

function missingCookieFlagsFromObject(
  optionsNode: AstNode | undefined,
  context: RuleContext,
  signsIn: boolean,
): string[] {
  const obj = resolveConstExpr(optionsNode, context);
  if (obj?.type !== "ObjectExpression" || isChangedLater(unwrapExpression(optionsNode), context)) return [];
  const { values, hasUnseen } = readFlags(obj, context);

  const missing: string[] = [];
  const secure = values.get("secure");
  const sameSite = values.get("sameSite");

  const httpOnlyBool = resolveStaticBoolean(values.get("httpOnly"), context);
  const secureBool = resolveStaticBoolean(secure, context);
  const explicitHttpOnlyFalse = httpOnlyBool === false;
  const explicitSecureFalse = secureBool === false;
  const explicitSameSiteInvalid = isInvalidSameSite(sameSite, context);

  // A page script reads some cookies on purpose, a CSRF token or a theme, and their code says so with
  // `httpOnly: false`, `secure: true` and `sameSite`. It has no business with the one that signs someone in.
  // `{ ...cookieOptions, httpOnly: false }` takes the other two from the project's own defaults, unless this file shows
  // that they aren't there.
  const isOwn = (name: string): boolean => getObjectProperty(obj, name) !== undefined;
  const isSpreadSafe =
    hasSpreadElement(obj) &&
    !isOwn("secure") &&
    !isOwn("sameSite") &&
    (hasUnseen || (secure !== undefined && sameSite !== undefined));
  const isReadOnPurpose =
    !signsIn &&
    explicitHttpOnlyFalse &&
    (isSpreadSafe || (secureBool === true && isExplicitSameSiteSafe(sameSite, context)));

  if (!isReadOnPurpose && (explicitHttpOnlyFalse || (!hasUnseen && !values.has("httpOnly")))) {
    missing.push("httpOnly: true");
  }
  if (explicitSecureFalse || (!hasUnseen && secure === undefined)) {
    missing.push("secure: true");
  }
  if (explicitSameSiteInvalid || (!hasUnseen && sameSite === undefined)) {
    missing.push('sameSite: "Lax" | "Strict"');
  }
  return missing;
}

function isExplicitSameSiteSafe(node: AstNode | null | undefined, context: RuleContext): boolean {
  const strVal = resolveStaticString(node, context);
  if (strVal === undefined) return false;
  const lower = strVal.trim().toLowerCase();
  return lower === "lax" || lower === "strict";
}

function missingCookieFlagsFromHeaderValue(headerValue: string, isFixed: boolean, name = ""): string[] {
  if (holdsNoSecret(isFixed ? headerValue : undefined, [headerValue.split("=")[0] ?? "", name])) return [];
  const lower = headerValue.toLowerCase();
  // Cookie deletion (`Max-Age=0`) does not mint a session cookie.
  if (/\bmax-age\s*=\s*0\b/.test(lower)) return [];

  const missing: string[] = [];
  if (!/;\s*httponly(?:\s*;|\s*$)/.test(lower)) missing.push("HttpOnly");
  if (!/;\s*secure(?:\s*;|\s*$)/.test(lower)) missing.push("Secure");
  if (!/;\s*samesite\s*=\s*(?:lax|strict|none)(?:\s*;|\s*$)/.test(lower)) missing.push("SameSite");
  return missing;
}

function getHeaderStaticParts(node: AstNode | null | undefined): string | undefined {
  const direct = getStringValue(node);
  if (direct !== undefined) return direct;
  const target = unwrapExpression(node);
  if (target?.type === "TemplateLiteral") {
    return (target.quasis ?? []).map((q) => q.value.cooked ?? q.value.raw).join("VALUE");
  }
  if (target?.type === "BinaryExpression" && target.operator === "+") {
    const left = getHeaderStaticParts(target.left) ?? "VALUE";
    const right = getHeaderStaticParts(target.right) ?? "VALUE";
    return `${left}${right}`;
  }
  return undefined;
}

/** `PREFERRED_TEAM` in `` `${PREFERRED_TEAM}=${team}; Path=/` ``. */
function cookieNameVariable(header: AstNode | undefined): string | undefined {
  return header?.type === "TemplateLiteral" && header.quasis?.[0]?.value.raw === ""
    ? nameOf(header.expressions?.[0])
    : undefined;
}

function isCookieDeletionOptions(optionsNode: AstNode | undefined, context: RuleContext): boolean {
  const obj = resolveConstExpr(optionsNode, context);
  if (obj?.type !== "ObjectExpression") return false;
  const option = (name: string): AstNode | undefined => {
    const value = getObjectProperty(obj, name)?.value;
    return isAstNode(value) ? resolveConstExpr(value, context) : undefined;
  };
  const maxAge = option("maxAge");
  // `-1` too. A `-lifetime` can be any number.
  const isNegative = maxAge?.type === "UnaryExpression" && maxAge.operator === "-";
  if (isNegative ? typeof unwrapExpression(maxAge.argument)?.value === "number" : maxAge?.value === 0) return true;
  const expires = option("expires");
  const isDate = expires?.type === "NewExpression" && getIdentifierName(expires.callee) === "Date";
  return isDate && unwrapExpression(expires.arguments?.[0])?.value === 0;
}

function resolveCookieOptionsArg(fnName: string, args: readonly AstNode[], context: RuleContext): AstNode | undefined {
  if (fnName === "setSignedCookie") {
    return args[4] ?? (resolveConstExpr(args[3], context)?.type === "ObjectExpression" ? args[3] : undefined);
  }
  if (fnName === "cookie") {
    return args[2];
  }
  // Support both 4-arg Hono `setCookie(c, name, val, opts)` and 3-arg `setCookie(name, val, opts)`.
  if (args[3] !== undefined) return args[3];
  if (resolveConstExpr(args[2], context)?.type === "ObjectExpression") return args[2];
  return undefined;
}

function isCookiesStoreSetCall(callee: AstNode): boolean {
  if (callee.type !== "MemberExpression" || getMemberPropertyName(callee) !== "set") return false;
  const obj = unwrapExpression(callee.object);
  if (obj?.type === "Identifier" && getIdentifierName(obj) === "cookieStore") return true;
  if (obj?.type === "MemberExpression" && getMemberPropertyName(obj) === "cookies") {
    const owner = getIdentifierName(unwrapExpression(obj.object));
    return owner !== undefined && ASTRO_COOKIE_OWNERS.has(owner);
  }
  return isCookiesCall(obj);
}

/** `cookies()` and `request.cookies()`. */
function isCookiesCall(node: AstNode | undefined): boolean {
  return node?.type === "CallExpression" && nameOf(node.callee) === "cookies";
}

/** A field of the one object in `store.set({ name, value })`, or undefined for a call with separate arguments. */
function cookieField(arg: AstNode | undefined, key: string, context: RuleContext): AstNode | undefined {
  const given = resolveConstExpr(arg, context);
  const value = given?.type === "ObjectExpression" ? getObjectProperty(given, key)?.value : undefined;
  return isAstNode(value) ? value : undefined;
}

function cookieName(arg: AstNode, context: RuleContext): string {
  const named = cookieField(arg, "name", context) ?? arg;
  return resolveStaticString(named, context) ?? nameOf(named) ?? "";
}

/**
 * Next.js's `(await cookies()).set(…)`, `jar.set(…)` after `const jar = await cookies()`, and `response.cookies.set(…)`.
 */
function isNextCookieSetCall(callee: AstNode, context: RuleContext): boolean {
  if (getMemberPropertyName(callee) !== "set") return false;
  const store = resolveConstExpr(callee.object, context);
  if (getMemberPropertyName(store) === "cookies") {
    return RESPONSE_NAMES.has(getIdentifierName(unwrapExpression(store?.object)) ?? "");
  }
  return isCookiesCall(store?.type === "AwaitExpression" ? unwrapExpression(store.argument) : store);
}

/**
 * They write a `Set-Cookie` text from a name, a value and options. A `serialize` of another library or of this project
 * can have the flags in it: `lucia.createSessionCookie(id).serialize()`.
 */
const COOKIE_WRITERS: ReadonlyMap<string, RegExp> = new Map([
  ["cookie", /^(?:default\.)?(?:serialize|stringifySetCookie)$/],
  ["hono/cookie", /^generateCookie$/],
  ["hono/utils/cookie", /^serialize$/],
]);

type CheckOptions = (optsNode: AstNode | undefined, at?: AstNode) => void;

/** Next.js sets no flag, and most of these cookies hold a choice, so only one that signs someone in counts. */
function checkNextCookieCall(
  args: readonly AstNode[],
  name: string,
  context: RuleContext,
  checkOptions: CheckOptions,
): void {
  if (!SIGNS_IN.test(name) || CSRF.test(name)) return;
  const isObject = cookieField(args[0], "name", context) !== undefined;
  // An empty value takes the cookie away.
  const value = isObject ? cookieField(args[0], "value", context) : args[1];
  if (resolveStaticString(value, context) !== "") checkOptions(isObject ? args[0] : args[2]);
}

/**
 * Effect's `Cookies` and `HttpServerResponse` calls. Returns true when the call was one of theirs, so the
 * generic setter checks below do not read it a second time.
 */
function checkEffectCookieCall(
  callee: AstNode,
  args: readonly AstNode[],
  context: RuleContext,
  checkOptions: CheckOptions,
): boolean {
  if (callee.type !== "MemberExpression") return false;
  const owner = getIdentifierName(unwrapExpression(callee.object));
  const method = getMemberPropertyName(callee);
  if (owner === undefined || method === undefined || !EFFECT_COOKIE_MODULES.has(owner)) return false;
  if (owner === "Cookies" && EFFECT_STORE_COOKIE.has(method)) return true;
  if (owner === "Cookies" && EFFECT_MAKE_COOKIE.has(method)) {
    checkOptions(args[2]);
    return true;
  }
  if (EFFECT_SET_COOKIE.has(method)) {
    // Dual API: (name, value, options) or (self, name, value, options).
    const dataFirst = getStringValue(resolveConstExpr(args[0], context)) === undefined;
    checkOptions(dataFirst ? args[3] : args[2]);
    return true;
  }
  if (!EFFECT_SET_COOKIES.has(method)) return false;
  const tuples = resolveConstExpr(args.at(-1), context);
  for (const tuple of tuples?.type === "ArrayExpression" ? (tuples.elements ?? []) : []) {
    const entry = resolveConstExpr(tuple, context);
    if (entry?.type === "ArrayExpression") checkOptions(entry.elements?.[2] ?? undefined, entry);
  }
  return true;
}

export const requireSecureCookieFlags: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require `HttpOnly`, `Secure`, and `SameSite` flags on `Set-Cookie` headers and `setCookie()` calls.",
    },
    messages: {
      missingFlags:
        "Cookie is missing required security flags ({{missing}}). Set `HttpOnly`, `Secure`, and `SameSite` (`Lax` or `Strict`) so cookies cannot be stolen over HTTP, XSS, or CSRF.",
    },
    schema: [],
  },
  create(context) {
    /** The options of one cookie, or none; `at` is where to report that there are none. */
    const checkOptions = (optsNode: AstNode | undefined, at: AstNode, names: readonly string[]): void => {
      if (optsNode === undefined) {
        context.report({
          node: at,
          messageId: "missingFlags",
          data: { missing: 'httpOnly: true, secure: true, sameSite: "Lax" | "Strict"' },
        });
        return;
      }
      if (isCookieDeletionOptions(optsNode, context)) return;
      const signsIn = names.some((name) => SIGNS_IN.test(name)) && !names.some((name) => CSRF.test(name));
      const missing = missingCookieFlagsFromObject(optsNode, context, signsIn);
      if (missing.length > 0) {
        context.report({ node: optsNode, messageId: "missingFlags", data: { missing: missing.join(", ") } });
      }
    };

    const checkHeader = (item: AstNode): void => {
      const header = resolveConstExpr(item, context);
      const { from = "", name = "" } =
        (header?.type === "CallExpression" ? importedName(header.callee, context) : undefined) ?? {};
      if (header !== undefined && COOKIE_WRITERS.get(from)?.test(name) === true) {
        const [first, second, options] = header.arguments ?? [];
        // `stringifySetCookie({ name, value, httpOnly: true })`.
        const isObject = resolveConstExpr(first, context)?.type === "ObjectExpression";
        const value = isObject ? cookieField(first, "value", context) : second;
        const names = first === undefined ? [] : [cookieName(first, context)];
        if (!holdsNoSecret(resolveStaticString(value, context), names)) {
          checkOptions(isObject ? first : options, item, names);
        }
        return;
      }
      const text = getHeaderStaticParts(header);
      if (text === undefined) return;
      const isFixed = resolveStaticString(item, context) !== undefined;
      const missing = missingCookieFlagsFromHeaderValue(text, isFixed, cookieNameVariable(header));
      if (missing.length > 0) {
        context.report({ node: item, messageId: "missingFlags", data: { missing: missing.join(", ") } });
      }
    };

    return {
      Property(node) {
        const key = getPropertyName(node.key, Boolean(node.computed));
        if (key?.toLowerCase() !== "set-cookie") return;
        const val = isAstNode(node.value) ? resolveConstExpr(node.value, context) : undefined;
        if (val === undefined) return;
        const headerNodes: readonly (AstNode | null | undefined)[] =
          val.type === "ArrayExpression" ? (val.elements ?? []) : [val];
        for (const item of headerNodes) {
          if (item === null || item === undefined) continue;
          checkHeader(item);
        }
      },
      CallExpression(node) {
        const args = node.arguments ?? [];
        // `setCookie(c, "session", id, ...)`, `setCookie("session", id, ...)`, or a constant that holds the name.
        const names = args.slice(0, 2).map((arg) => cookieName(arg, context));
        const checkOptsObject: CheckOptions = (optsNode, at) => {
          const isSigned = nameOf(node.callee) === "setSignedCookie";
          const valueAt = isSigned ? 2 : (optsNode === undefined ? args.length : args.indexOf(optsNode)) - 1;
          // One of several cookies in a list has its value beside its options, and not here.
          if (at === undefined && holdsNoSecret(resolveStaticString(args[valueAt], context), names)) return;
          checkOptions(optsNode, at ?? node, names);
        };

        const callee = unwrapExpression(node.callee);
        if (callee === undefined || checkEffectCookieCall(callee, args, context, checkOptsObject)) return;

        // First, since a `cookieStore` is often what `await cookies()` gave.
        if (isNextCookieSetCall(callee, context)) {
          checkNextCookieCall(args, names[0] ?? "", context, checkOptsObject);
          return;
        }

        if (isCookiesStoreSetCall(callee)) {
          const optsNode =
            args[2] ?? (resolveConstExpr(args[0], context)?.type === "ObjectExpression" ? args[0] : undefined);
          checkOptsObject(optsNode);
          return;
        }

        const fnName = callee.type === "MemberExpression" ? getMemberPropertyName(callee) : getIdentifierName(callee);
        if (fnName !== undefined && COOKIE_SETTERS.has(fnName)) {
          // 1-arg `req.cookie("sid")` is a getter (e.g. Hono), not a cookie setter.
          if (fnName === "cookie" && args.length < 2) return;
          checkOptsObject(resolveCookieOptionsArg(fnName, args, context));
          return;
        }

        if (
          callee.type === "MemberExpression" &&
          fnName !== undefined &&
          HEADER_SETTERS.has(fnName) &&
          args.length >= 2 &&
          getStringValue(resolveConstExpr(args[0], context))?.toLowerCase() === "set-cookie"
        ) {
          const rawHeaderArg = resolveConstExpr(args[1], context);
          const headerNodes: readonly (AstNode | null | undefined)[] =
            rawHeaderArg?.type === "ArrayExpression" ? (rawHeaderArg.elements ?? []) : [args[1]];
          for (const item of headerNodes) {
            if (item === null || item === undefined) continue;
            checkHeader(item);
          }
        }
      },
    };
  },
};
