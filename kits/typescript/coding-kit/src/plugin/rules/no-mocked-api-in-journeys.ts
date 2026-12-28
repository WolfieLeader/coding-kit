import {
  findVariable,
  FUNCTION_TYPES,
  functionOf,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getStringValue,
  hasSpreadElement,
  isAllowedRelativePath,
  isAstNode,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const PLAYWRIGHT_TARGETS = new Set(["page", "context", "browserContext"]);
const E2E_FOLDER_RE = /(?:^|[\\/])(?:e2e|journeys)[\\/]/i;
const E2E_NAME_RE = /[._-]e2e\.[cm]?[tj]sx?$/i;
/** `**\/api/orders`, a regex's `/api\b` and `/api(?:/|$)`, and neither a page about the API, `/docs/api/orders`, nor files, `/assets/api/`. */
const DEFAULT_API_RE = /(?:^|(?<!(?:^|\/)(?:assets|docs|static))\/)api(?:[/?([]|\$?$|\\b)|\/_serverFn(?:\/|$)/i;
/**
 * A file that the site serves, and no answer of its API: `/api/logo.png`. A `.ts` isn't one: a dev server serves the
 * app's own API client by that name, and another file in its place answers every call. Nor is `.js*`: that is `.json` too.
 */
const STATIC_FILE_RE = /\.(?:m?js|(?:avif|css|gif|html?|ico|jpe?g|map|png|svg|webp|woff2?)\**)[($]*$/i;
const EXTERNAL_URL_RE = /^https?:\/\/([^/?#]+)/i;
const LOCALHOST_HOST_RE = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;

/** `^https?://api.stripe.com/`. In `^https://[^/]+/`, the host is any one, also ours. */
const EXTERNAL_PATTERN_RE = /^\^?https?\??:\/\/[^/]*[\w-]\.[a-z]{2,}(?::\d+)?(?:\/|$)/i;

function isExternalThirdPartyUrl(pattern: string, isRegExp: boolean): boolean {
  if (isRegExp) return EXTERNAL_PATTERN_RE.test(pattern);
  const match = EXTERNAL_URL_RE.exec(pattern.trim());
  if (match === null || match[1] === undefined) return false;
  return !LOCALHOST_HOST_RE.test(match[1]);
}

interface NoMockedApiOptions {
  /** What the URL of an internal API holds: a part of its path, or a regular expression for one. */
  readonly apiPrefixes?: readonly string[];
  /** Files and folders that hold no journey, such as a test of the error page. */
  readonly allowPaths?: readonly string[];
}

const prefixPatterns = new Map<string, RegExp | undefined>();

/** `"/(?:orders|accounts)"` as a pattern. A glob (`"**\/rpc/*"`, `"/rpc/*"`) or invalid regex only counts as text. */
function prefixPattern(prefix: string): RegExp | undefined {
  if (!prefixPatterns.has(prefix)) {
    let compiled: RegExp | undefined;
    if (!prefix.includes("*")) {
      try {
        compiled = new RegExp(prefix);
      } catch {
        compiled = undefined;
      }
    }
    prefixPatterns.set(prefix, compiled);
  }
  return prefixPatterns.get(prefix);
}

/** What stands before a path: the `**` of a glob, or a site. */
const BEFORE_PATH = /^(?:\*\*|\^?https?:\/\/[^/]*)/;

/** Whether a route is under a configured prefix, which may start at the path: `"^/users"`. */
function hasPrefix(route: string, prefix: string): boolean {
  const pattern = prefixPattern(prefix);
  return (
    route.includes(prefix) || pattern?.test(route) === true || pattern?.test(route.replace(BEFORE_PATH, "")) === true
  );
}

/** The pattern in `new RegExp("/api/")` and `RegExp("/api/")`. */
function madePattern(node: AstNode | undefined): AstNode | undefined {
  const isMade = node?.type === "NewExpression" || node?.type === "CallExpression";
  return isMade && getIdentifierName(unwrapExpression(node.callee)) === "RegExp" ? node.arguments?.[0] : undefined;
}

/** `/\/api\/v1\.0/` is about the path `/api/v1.0`. A `\w` stays one. */
const withoutEscapes = (source: string): string => source.replaceAll(/\\([^\w])/g, "$1");

/** The text of a route pattern, with `*` for each part that this file doesn't show. */
function routePatternText(node: AstNode | null | undefined, context: RuleContext, depth = 6): string | undefined {
  const pattern = resolveConstExpr(node, context);
  const text = getStringValue(pattern);
  if (pattern === undefined || text !== undefined || depth === 0) return text;
  const partText = (part: AstNode | null | undefined): string => routePatternText(part, context, depth - 1) ?? "*";
  if (pattern.type === "Literal" && pattern.value instanceof RegExp) {
    return withoutEscapes(pattern.value.source);
  }
  const made = madePattern(pattern);
  if (made !== undefined) {
    const source = routePatternText(made, context, depth - 1);
    return source === undefined ? undefined : withoutEscapes(source);
  }
  if (pattern.type === "TemplateLiteral") {
    const parts = (pattern.expressions ?? []).map((part) => partText(part));
    return (pattern.quasis ?? []).map(({ value }, at) => (value.cooked ?? value.raw) + (parts[at] ?? "")).join("");
  }
  return pattern.type === "BinaryExpression" ? partText(pattern.left) + partText(pattern.right) : undefined;
}

/** The last group of a pattern with none inside it, and a `?` after it: `(?:a|b)`, `(a|b)?`, and no `(?=a)`. */
const INNER_GROUP = /\((?:\?:|\?<\w+>|(?!\?))([^()]*)\)(\??)/;
const MAX_TEXTS = 64;

/** Each text that a pattern with groups stands for: `/api/orders` and `/api/items` for `/api/(orders|items)`. */
function textsOf(pattern: string): readonly string[] {
  const texts = [pattern];
  for (let at = 0; at < texts.length && texts.length < MAX_TEXTS;) {
    const text = texts[at] ?? "";
    const [group, inside = "", mark] = INNER_GROUP.exec(text) ?? [];
    if (group === undefined) {
      at += 1;
      continue;
    }
    const parts = [...inside.split("|"), ...(mark === "?" ? [""] : [])];
    texts.splice(at, 1, ...parts.map((part) => text.replace(group, () => part)));
  }
  return texts;
}

/** Whether a pattern's path ends in a static file. The query of `/api/export?file=a.png` names one too. */
function isStaticFile(pattern: string, isRegExp: boolean): boolean {
  const [path = ""] = pattern.split(/[?#]/, 1);
  // `/\/api\/client\.js/` has no end, so it goes on like `.js*`.
  const goesOn = isRegExp && path === pattern && !path.endsWith("$");
  return STATIC_FILE_RE.test(goesOn ? `${path}*` : path);
}

/** False for a name that is only a label: the `route` of `{ route: 1 }` and `x.route`. */
function readsVariable(node: AstNode): boolean {
  if (node.type !== "Identifier") return false;
  const { parent } = node;
  if (parent?.computed === true || parent?.shorthand === true) return true;
  return !(
    (parent?.type === "MemberExpression" && parent.property === node) ||
    (parent?.type === "Property" && parent.key === node)
  );
}

/** `response`, `await response.json()` and `{ ...json, late: true }` all come from `await route.fetch()`. */
function comesFromServer(value: AstNode, routeName: string, context: RuleContext, depth = 4): boolean {
  let found = false;
  walkAst(value, (node) => {
    if (found || !readsVariable(node)) return !found;
    if (getIdentifierName(node) === routeName) {
      found = node.parent?.type === "MemberExpression" && getMemberPropertyName(node.parent) === "fetch";
      return !found;
    }
    const source = depth > 0 ? findVariable(node, context)?.defs?.[0]?.node?.init : undefined;
    found = isAstNode(source) && comesFromServer(source, routeName, context, depth - 1);
    return !found;
  });
  return found;
}

/** A call that runs a function of this file, which says what the function's parameters stand for. */
interface Frame {
  readonly fn: AstNode;
  readonly call: AstNode;
  /** Where the call stands, and where the function was made. */
  readonly caller: Frame | undefined;
  readonly closure: Frame | undefined;
}

interface Placed {
  readonly node: AstNode | undefined;
  readonly frame: Frame | undefined;
}

/** What a name stands for, also a parameter: `(route) => …` for the `handler` of `only("GET", (route) => …)`. */
function valueOf(given: AstNode | null | undefined, frame: Frame | undefined, context: RuleContext): Placed {
  const node = resolveConstExpr(given, context);
  const name = node?.type === "Identifier" ? findVariable(node, context)?.defs?.[0]?.name : undefined;
  for (let at = name == null ? undefined : frame; at !== undefined; at = at.closure) {
    const index = at.fn.params?.findIndex((param) => param === name) ?? -1;
    if (index !== -1) return valueOf(at.call.arguments?.[index], at.caller, context);
  }
  return { node, frame };
}

/** What a function returns at its end, or undefined when it may return something else before. */
function returnedAtEnd(fn: AstNode): AstNode | undefined {
  const body = isAstNode(fn.body) ? fn.body : undefined;
  if (body?.type !== "BlockStatement") return body;
  const returns: AstNode[] = [];
  walkAst(body, (node) => {
    if (node.type === "ReturnStatement") returns.push(node);
    return !FUNCTION_TYPES.has(node.type);
  });
  const last = getBlockStatements(body).at(-1);
  return returns.length === 1 && returns[0] === last ? (last?.argument ?? undefined) : undefined;
}

/** The function that a handler is, also one that a helper of this file makes: `only("GET", handler)`. */
function handlerOf(
  given: AstNode | null | undefined,
  from: Frame | undefined,
  context: RuleContext,
  depth: number,
): { readonly fn: AstNode; readonly frame: Frame | undefined } | undefined {
  const { node, frame } = valueOf(given, from, context);
  const fn = functionOf(node, context);
  if (fn !== undefined) return { fn, frame };
  if (node?.type !== "CallExpression" || depth === 0) return undefined;
  const maker = handlerOf(node.callee, frame, context, depth - 1);
  if (maker === undefined) return undefined;
  const made: Frame = { fn: maker.fn, call: node, caller: frame, closure: maker.frame };
  return handlerOf(returnedAtEnd(maker.fn), made, context, depth - 1);
}

/** A failure (`status` 400 or above) or a changed copy of the real server's answer, never an invented success. */
function isAllowedFulfill(call: AstNode, routeName: string, frame: Frame | undefined, context: RuleContext): boolean {
  const options = unwrapExpression(call.arguments?.[0]);
  if (options?.type !== "ObjectExpression" || hasSpreadElement(options)) return false;
  const option = (name: string): AstNode | undefined => {
    const value = getObjectProperty(options, name)?.value;
    return isAstNode(value) ? value : undefined;
  };
  const status = valueOf(option("status"), frame, context).node;
  if (typeof status?.value === "number" && status.value >= 400) return true;
  // `for (const status of [500, 503])` and `fault.status`: a success needs no name for its status.
  let name = status;
  while (name?.type === "MemberExpression") name = unwrapExpression(name.object);
  if (name?.type === "Identifier" && findVariable(name, context) !== undefined) return true;
  if (option("response") === undefined) return false;
  return ["response", "status", "json", "body", "path"]
    .map((name) => option(name))
    .every((value) => value === undefined || comesFromServer(value, routeName, context));
}

function isAllowedRouteCall(
  call: AstNode,
  method: string | undefined,
  routeName: string,
  frame: Frame | undefined,
  context: RuleContext,
): boolean {
  switch (method) {
    case "request":
    case "abort":
      return true;
    case "fulfill":
      return isAllowedFulfill(call, routeName, frame, context);
    case "continue":
    case "fallback":
    case "fetch":
      // With arguments these change the request, so the server never sees the one the app sent.
      return (call.arguments ?? []).length === 0;
    default:
      return false;
  }
}

/**
 * Returns true when the handler given to `page.route(pattern, handler)` only observes the request, forwards it
 * unmodified, never answers it (`() => new Promise(() => {})`, for a page that is loading), or injects a fault a real
 * server cannot be told to produce. A function of this file that gets `route` is read too. Any other use of `route`
 * (an alias, an argument of an import) is not proven, because that code could fulfill it.
 */
function isAllowedHandler(
  given: AstNode | null | undefined,
  from: Frame | undefined,
  context: RuleContext,
  /** The call that hands `route` on, and which argument it is there. */
  passed?: { readonly call: AstNode; readonly index: number },
  depth = 4,
): boolean {
  const handler = depth === 0 ? undefined : handlerOf(given, from, context, depth);
  if (handler === undefined) return false;
  const { fn } = handler;
  if (!isAstNode(fn.body)) return false;
  const params = fn.params ?? [];
  const param = params[passed?.index ?? 0];
  // Without the `route`, it can't answer.
  if (param === undefined) return params.every(({ type }) => type !== "RestElement");
  const routeName = getIdentifierName(unwrapExpression(param));
  if (routeName === undefined) return false;
  const frame = passed === undefined ? handler.frame : { fn, call: passed.call, caller: from, closure: handler.frame };

  let isAllowed = true;
  walkAst(fn.body, (child) => {
    if (!isAllowed) return false;
    if (getIdentifierName(child) !== routeName || !readsVariable(child)) return undefined;
    const user = child.parent;
    const index = user?.type === "CallExpression" ? (user.arguments ?? []).indexOf(child) : -1;
    if (user?.type === "CallExpression" && index !== -1) {
      isAllowed = isAllowedHandler(user.callee, frame, context, { call: user, index }, depth - 1);
      return undefined;
    }
    const call = user?.parent;
    isAllowed =
      user?.type === "MemberExpression" &&
      call?.type === "CallExpression" &&
      call.callee === user &&
      isAllowedRouteCall(call, getMemberPropertyName(user), routeName, frame, context);
    return undefined;
  });
  return isAllowed;
}

export const noMockedApiInJourneys: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow `page.route()` / `context.route()` answering first-party API endpoints with an invented success in E2E journey tests, so journeys exercise real backend contracts. Fault injection stays allowed.",
    },
    messages: {
      mockedApi:
        "Do not mock first-party API routes (`{{pattern}}`) via `{{receiver}}.route()` in E2E journey tests — exercise the real server/database contract or move mocked tests to unit/component tests. To test a failure, use `route.abort()` or `route.fulfill({ status: 503 })`; to change part of a real answer, pass `route.fetch()`'s result as `response`.",
    },
    schema: [
      {
        type: "object",
        properties: {
          apiPrefixes: { type: "array", items: { type: "string" } },
          allowPaths: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const filename = context.filename;
    if (!E2E_FOLDER_RE.test(filename) && !E2E_NAME_RE.test(filename)) {
      return {};
    }
    const options = (context.options?.[0] ?? {}) as NoMockedApiOptions;
    const customPrefixes = options.apiPrefixes ?? [];
    const allowPaths = options.allowPaths ?? [];
    if (allowPaths.length > 0 && isAllowedRelativePath(context, allowPaths)) return {};

    const isOwnApi = (text: string, isRegExp: boolean): boolean => {
      const isExternal = isExternalThirdPartyUrl(text, isRegExp);
      if (isStaticFile(text, isRegExp)) return false;
      return customPrefixes.length > 0
        ? customPrefixes.some((prefix) => (!isExternal || prefix.includes("://")) && hasPrefix(text, prefix))
        : !isExternal && DEFAULT_API_RE.test(text);
    };

    return {
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        if (getMemberPropertyName(callee) !== "route") return;

        const receiver = getIdentifierName(unwrapExpression(callee.object));
        if (receiver === undefined || !PLAYWRIGHT_TARGETS.has(receiver)) return;

        const pattern = resolveConstExpr(node.arguments?.[0], context);
        const patternText = routePatternText(pattern, context);
        if (patternText === undefined) return;
        const isRegExp = pattern?.value instanceof RegExp || madePattern(pattern) !== undefined;
        const texts = isRegExp ? textsOf(patternText) : [patternText];
        if (!texts.some((text) => isOwnApi(text, isRegExp))) return;
        if (isAllowedHandler(node.arguments?.[1], undefined, context)) return;

        context.report({
          node,
          messageId: "mockedApi",
          data: { receiver, pattern: patternText },
        });
      },
    };
  },
};
