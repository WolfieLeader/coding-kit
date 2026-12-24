import {
  findVariable,
  FUNCTION_TYPES,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAstNode,
  nameOf,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
} from "./ast.ts";
import { isChecked, isGuarded, letsAnyTextIn, originOf, REQUEST_NAMES } from "./origin.ts";

const TRUSTED_URL_BASE_OWNERS = new Set(["req", "request", "location"]);
const TRUSTED_URL_BASE_PROPS = new Set(["url", "origin"]);
/** Whatever follows one of these picks the site: nothing, `/`, `//` and `https://`. */
const BEFORE_HOST = /^(?:https?:)?\/{0,2}$/;
/** `https://example.com`, with no slash yet: `.evil.com` or `@evil.com` right after it picks another site. */
const OPEN_HOST = /^https?:\/\/[^/?#]+$/;
/** They return the URL that the object holds. */
const URL_TEXTS = new Set(["href", "toString"]);
/** A write to one of them picks another site. */
const SITE_PARTS = /^(?:host|hostname|href)$/;
/** They return a part of a text, or the same one in another form. */
const CUTS = /^(?:at|pop|replace|replaceAll|shift|slice|split|substring|toLowerCase|toString|trim)$/;
/** Whichever of them the code checked, the URL can go to no other site. */
const URL_HOSTS = ["origin", "host", "hostname"];

function isTrustedUrlBase(node: AstNode | undefined): boolean {
  const base = unwrapExpression(node);
  if (base === undefined) return true;
  if (getStringValue(base) !== undefined) return true;
  if (base.type === "MemberExpression") {
    const prop = getMemberPropertyName(base);
    if (prop === undefined || !TRUSTED_URL_BASE_PROPS.has(prop)) return false;
    const obj = unwrapExpression(base.object);
    const ownerName = obj?.type === "MemberExpression" ? getMemberPropertyName(obj) : getIdentifierName(obj);
    return ownerName !== undefined && TRUSTED_URL_BASE_OWNERS.has(ownerName);
  }
  return false;
}

/** The query and the fragment of a URL start with `?` and `#`, or are empty. */
const AFTER_PATH = new Set(["hash", "search"]);

/** `req.originalUrl` begins with a `/`. */
function isRequestPath(target: AstNode | undefined): boolean {
  const isPath = /^(?:originalUrl|path|url)$/.test(getMemberPropertyName(target) ?? "");
  return isPath && REQUEST_NAMES.has(nameOf(target?.object) ?? "");
}

/** `pathname` and `url`, for `url.pathname` and for `pathname` from `const { pathname } = url`. */
function partOf(
  target: AstNode | undefined,
  context: RuleContext,
): { readonly name?: string | undefined; readonly owner?: AstNode | null | undefined } {
  if (target?.type !== "Identifier") return { name: getMemberPropertyName(target), owner: target?.object };
  const { node: declared, name } = findVariable(target, context)?.defs?.[0] ?? {};
  if (declared?.id?.type !== "ObjectPattern") return {};
  return { name: getPropertyName(name?.parent?.key, name?.parent?.computed), owner: declared.init };
}

/** `next` in `${origin}${next}`. Only a request puts more than a path there: `fetch(BASE + path)` is how a client is built. */
function gluedParts(node: AstNode | null | undefined, context: RuleContext): readonly AstNode[] {
  const target = unwrapExpression(node);
  if (target?.type === "ConditionalExpression" && isAstNode(target.consequent)) {
    return [...gluedParts(target.consequent, context), ...gluedParts(target.alternate, context)];
  }
  const start = target?.type === "TemplateLiteral" ? target.quasis?.[0]?.value.cooked : undefined;
  const { name: key = "", owner } = partOf(target, context);
  const made = resolveConstExpr(owner, context);
  // `const { search } = new URL(…)`, and not the one of `c.req.query()`.
  const name = target?.type !== "Identifier" || /url$|^location$/i.test(nameOf(made?.callee ?? made) ?? "") ? key : "";
  if (start?.startsWith("?") === true || AFTER_PATH.has(name) || isRequestPath(target)) return [];
  // The path of a web address begins with a `/`. In `a:.evil.example` it does not.
  if (name === "pathname" && hostParts(owner, context).length === 0) return [];
  return target !== undefined && originOf(target, context) === "request" ? [target] : [];
}

/** What follows a text written here: a host after `https://` or `/`, a path after `https://example.com/`. */
function templateHostParts({ quasis, expressions }: AstNode, context: RuleContext): readonly AstNode[] {
  const [head = "", between] = (quasis ?? []).map(({ value }) => value.cooked ?? "");
  const [first, second] = expressions ?? [];
  if (OPEN_HOST.test(head)) return gluedParts(first, context);
  if (!BEFORE_HOST.test(head)) return [];
  return [...hostParts(first, context), ...(between === "" ? gluedParts(second, context) : [])];
}

function sumHostParts({ left, right }: AstNode, context: RuleContext): readonly AstNode[] {
  const start = getStringValue(left);
  if (start !== undefined && BEFORE_HOST.test(start)) return hostParts(right, context);
  // In `a + b + c`, only `b` touches `a`.
  const isGlued = unwrapExpression(left)?.type !== "BinaryExpression" && (start === undefined || OPEN_HOST.test(start));
  return [...hostParts(left, context), ...(isGlued ? gluedParts(right, context) : [])];
}

function newUrlHostParts([path, base]: readonly AstNode[], context: RuleContext): readonly AstNode[] {
  if (base === undefined && isTrustedUrlBase(path)) return [];
  return [...hostParts(path, context), ...(isTrustedUrlBase(base) ? [] : hostParts(base, context))];
}

/**
 * `next` past `if (new URL(next, SITE).origin !== SITE) return`, also with the URL in a const. Its host alone is not
 * enough: `javascript://example.com/%0aalert(1)` has the right one.
 */
function isCheckedAsUrl(use: AstNode, context: RuleContext): boolean {
  const text = context.sourceCode.getText(use);
  return isGuarded(use, context, (part, negated) => {
    if (part.type !== "BinaryExpression" || part.operator !== (negated ? "!==" : "===")) return false;
    const sides = [part.left, part.right].map((side) => unwrapExpression(side));
    return sides.some((side, index) => {
      if (side === undefined || getMemberPropertyName(side) !== "origin") return false;
      const url = resolveConstExpr(side.object, context);
      const isMade = url?.type === "NewExpression" && getIdentifierName(url.callee) === "URL";
      const [made] = url?.arguments ?? [];
      return (
        isMade &&
        made !== undefined &&
        context.sourceCode.getText(made) === text &&
        !letsAnyTextIn(sides[1 - index], context)
      );
    });
  });
}

/** `url` in `url.href`, `url.toString()`, `String(url)` and `` `${url}` ``, also through a const. */
function urlIn(text: AstNode | null | undefined, context: RuleContext, depth = 0): AstNode | undefined {
  const target = resolveConstExpr(text, context);
  const callee = target?.type === "CallExpression" ? unwrapExpression(target.callee) : target;
  const isAlone = target?.type === "TemplateLiteral" && target.quasis?.every(({ value }) => value.raw === "") === true;
  const [first] = getIdentifierName(callee) === "String" ? (target?.arguments ?? []) : [];
  const holder = URL_TEXTS.has(getMemberPropertyName(callee) ?? "") ? callee?.object : first;
  const inner = isAlone ? target.expressions?.[0] : holder;
  return inner == null || depth > 4 ? unwrapExpression(text) : urlIn(inner, context, depth + 1);
}

/**
 * `location.href = url.href` past a check of `url.host` alone: in a browser, `javascript://example.com/%0aalert(1)`
 * has the right host and runs code. A server's redirect can't do that.
 */
export function mayRunCode(text: AstNode | null | undefined, context: RuleContext, depth = 0): boolean {
  const made = resolveConstExpr(text, context);
  if (made?.type === "ConditionalExpression" && isAstNode(made.consequent) && depth < 5) {
    return [made.consequent, made.alternate].some((part) => mayRunCode(part, context, depth + 1));
  }
  const url = urlIn(text, context);
  const isPast = (part: string): boolean => url !== undefined && isChecked(url, context, [part]);
  return (isPast("host") || isPast("hostname")) && !isPast("origin") && !isPast("protocol");
}

/**
 * The path of `https://example.com//evil.example` is another site, but for a check of `url.origin` or `url.protocol` and
 * `if (url.pathname.startsWith("//")) return`. Without the first, `a:https://evil.example` has that whole URL as its
 * path, and `a:/\evil.example` keeps a `\` that `https:` turns into `/`.
 */
function isCheckedPath(use: AstNode, context: RuleContext): boolean {
  const path = resolveConstExpr(use, context);
  const url = path?.object;
  if (getMemberPropertyName(path) !== "pathname" || !isAstNode(url)) return false;
  if (!isChecked(url, context, ["origin"]) && !isChecked(url, context, ["protocol"])) return false;
  const text = context.sourceCode.getText(use);
  return isGuarded(use, context, (part, negated) => {
    const callee = part.type === "CallExpression" ? unwrapExpression(part.callee) : undefined;
    const [argument] = part.arguments ?? [];
    if (!negated || argument === undefined || !isAstNode(callee?.object)) return false;
    // `url.pathname.startsWith("//")` or `/^\/\//.test(url.pathname)`.
    const asked = getMemberPropertyName(callee) === "test" ? argument : callee.object;
    const pattern = asked === argument ? callee.object : argument;
    const isStart = getMemberPropertyName(callee) === "startsWith" && getStringValue(pattern) === "//";
    const isPattern = asked === argument && /^\/\^\\\/(?:\\\/|\{2,\})\/$/.test(context.sourceCode.getText(pattern));
    return (isStart || isPattern) && context.sourceCode.getText(asked) === text;
  });
}

/** Whether the code compared this text, or the site of the URL that it makes, with one of its own. */
export function isCheckedUrl(use: AstNode, context: RuleContext): boolean {
  return isChecked(use, context) || isCheckedAsUrl(use, context);
}

/** `host` in `host.split(":")[0]` and `host.replace("www.", "")`: what the code cuts a text out of. */
function cutFrom(text: AstNode | null | undefined, context: RuleContext): AstNode | undefined {
  const target = unwrapExpression(text);
  const isCall = target?.type === "CallExpression";
  const member = isCall ? unwrapExpression(target.callee) : target;
  const name = getMemberPropertyName(member) ?? "";
  const isCut = isCall
    ? CUTS.test(name) && target.arguments?.every((part) => originOf(part, context) !== "request") === true
    : /^\d+$/.test(name);
  return isCut && isAstNode(member?.object) ? cutFrom(member.object, context) : target;
}

/** `req.headers.host.split(":")` for the `name` in `const [name] = req.headers.host.split(":")`. */
function listBehind(name: AstNode, context: RuleContext): AstNode | undefined {
  const declared = findVariable(name, context)?.defs?.[0]?.node;
  return declared?.id?.type === "ArrayPattern" ? (declared.init ?? undefined) : undefined;
}

const HOST_HEADERS = new Set(["host", "x-forwarded-host", "x-forwarded-server", "x-original-host"]);
/** What has the headers of a request, by its name: `config.get("host")` and `searchParams.get("host")` read none. */
const READERS = /^(?:ctx|h|hdrs|req(?:uest)?|\w*headers?(?:list|store)?)$/i;

/** `host` from `const { host } = req.headers`. */
function isTakenFromHeaders(target: AstNode, context: RuleContext): boolean {
  if (target.type !== "Identifier") return false;
  const { name = "", owner } = partOf(target, context);
  return HOST_HEADERS.has(name.toLowerCase()) && getMemberPropertyName(unwrapExpression(owner)) === "headers";
}

/** `(await headers()).get("host")`, `ctx.get("host")` and `(req?.headers ?? (await headers())).get("host")`. */
function readsHeaders(call: AstNode, context: RuleContext): boolean {
  const callee = unwrapExpression(call.callee);
  const method = getMemberPropertyName(callee);
  if (method !== "get") return method === "header";
  const made = resolveConstExpr(callee?.object, context);
  // A choice, or `new Map(Object.entries(req.headers))`, has no name of its own.
  if (/^(?:Conditional|Logical|New)Expression$/.test(made?.type ?? "")) {
    return /headers?\b/i.test(context.sourceCode.getText(made));
  }
  const reader = made?.type === "AwaitExpression" ? unwrapExpression(made.argument) : made;
  const taken = reader?.type === "Identifier" ? partOf(reader, context).name : undefined;
  return READERS.test(taken ?? nameOf(reader?.callee ?? reader) ?? "");
}

/** `c.req.header("host")`, `(await headers()).get("host")`, `req.headers.host` and `req.hostname`. */
export function readsHost(node: AstNode | null | undefined, context: RuleContext, seen = new Set<AstNode>()): boolean {
  const target = cutFrom(resolveConstExpr(cutFrom(node, context), context), context);
  // `var url = url || …` leads back to itself.
  if (target === undefined || seen.has(target)) return false;
  seen.add(target);
  if ([node, target].some((part) => part != null && isChecked(part, context))) return false;
  const isRead = (part: AstNode | null | undefined): boolean => readsHost(part, context, seen);
  if (target.type === "LogicalExpression") return [target.left, target.right].some(isRead);
  if (target.type === "ConditionalExpression" && isAstNode(target.consequent)) {
    return [target.consequent, target.alternate].some(isRead);
  }
  if (target.type === "Identifier") {
    return (
      isTakenFromHeaders(target, context) ||
      isRead(resolveConstExpr(target, context) ?? target) ||
      isRead(listBehind(target, context))
    );
  }
  if (target.type === "CallExpression") {
    const [first] = target.arguments ?? [];
    if (getIdentifierName(target.callee) === "String") return isRead(first);
    return readsHeaders(target, context) && HOST_HEADERS.has(getStringValue(first)?.toLowerCase() ?? "");
  }
  const name = getMemberPropertyName(target)?.toLowerCase() ?? "";
  const owner = unwrapExpression(target.object);
  if (getMemberPropertyName(owner) === "headers") return HOST_HEADERS.has(name);
  return name === "hostname" && REQUEST_NAMES.has(getIdentifierName(owner) ?? "");
}

/** The function of this file that a call runs, or undefined for one that another file has, or that a value stands for. */
export function calledFunction(call: AstNode, context: RuleContext): AstNode | undefined {
  const callee = unwrapExpression(call.callee);
  const variable = callee?.type === "Identifier" ? findVariable(callee, context) : undefined;
  const defined = variable?.defs?.[0]?.node;
  const isReplaced = variable?.references.some((ref) => ref.init !== true && ref.isWrite?.() === true) === true;
  const fn = defined?.type === "VariableDeclarator" ? unwrapExpression(defined.init) : defined;
  return fn === undefined || isReplaced || !FUNCTION_TYPES.has(fn.type) ? undefined : fn;
}

/** What a function of this file returns. */
function returnsOf(call: AstNode, context: RuleContext): readonly AstNode[] | undefined {
  const fn = calledFunction(call, context);
  if (fn === undefined || !isAstNode(fn.body)) return undefined;
  if (fn.async === true || fn.generator === true) return undefined;
  if (fn.body.type !== "BlockStatement") return [fn.body];
  const returned: AstNode[] = [];
  walkAst(fn.body, (inner) => {
    if (FUNCTION_TYPES.has(inner.type)) return false;
    if (inner.type === "ReturnStatement" && isAstNode(inner.argument)) returned.push(inner.argument);
    return undefined;
  });
  return returned;
}

type Parts = readonly AstNode[];

/** What one answer has found so far, for what it read as a URL and as a name of a site. */
let found: { readonly asUrl: Map<unknown, Parts>; readonly asSite: Map<unknown, Parts> } | undefined;

/** Reads each part once: code can use a value many times, and lead back to itself (`url.href = url.href + "/"`). */
function once(parts: Map<unknown, Parts> | undefined, part: unknown, read: () => Parts): Parts {
  const known = parts?.get(part);
  if (known !== undefined) return known;
  parts?.set(part, []);
  const made = [...new Set(read())];
  parts?.set(part, made);
  return made;
}

/** `url.host = value` and `url.href = value`, which pick another site after the URL was made. */
function writtenHosts(node: AstNode | null | undefined, context: RuleContext): readonly AstNode[] {
  const url = unwrapExpression(node);
  const variable = url?.type === "Identifier" ? findVariable(url, context) : undefined;
  if (variable === undefined) return [];
  return once(found?.asSite, variable, () =>
    variable.references.flatMap(({ identifier: { parent } }) => {
      const write = parent?.type === "MemberExpression" ? parent.parent : undefined;
      const value = write?.type === "AssignmentExpression" && write.left === parent ? write.right : undefined;
      const part = getMemberPropertyName(parent) ?? "";
      if (!isAstNode(value) || !SITE_PARTS.test(part)) return [];
      return part === "href" ? hostParts(value, context) : siteParts(value, context);
    }),
  );
}

/**
 * What a name of a site is made of, `tenant` in `${tenant}.example.com`: `evil.example/` in it ends the host there. The
 * `url.host` in `www.${url.host}` is what `url` was made of.
 */
function siteParts(node: AstNode | null | undefined, context: RuleContext): readonly AstNode[] {
  const use = cutFrom(node, context);
  const target = cutFrom(resolveConstExpr(use, context), context);
  if (use === undefined || target === undefined || isChecked(use, context)) return [];
  return once(found?.asSite, target, () => madeSiteParts(use, target, context));
}

/** The same for what a name was made from. */
function madeSiteParts(use: AstNode, target: AstNode, context: RuleContext): Parts {
  const { type, left, right, expressions = [], consequent, alternate } = target;
  if (type === "TemplateLiteral") return expressions.flatMap((part) => siteParts(part, context));
  if (type === "ConditionalExpression" || type === "LogicalExpression" || type === "BinaryExpression") {
    return [left, right, consequent, alternate].filter(isAstNode).flatMap((part) => siteParts(part, context));
  }
  const url = resolveConstExpr(target.object, context);
  if (URL_HOSTS.includes(getMemberPropertyName(target) ?? "") && url?.type === "NewExpression") {
    return hostParts(target.object, context);
  }
  const list = type === "Identifier" ? listBehind(target, context) : undefined;
  return list === undefined ? [use] : siteParts(list, context);
}

/** What the callers of a function pass for the parameter `name`, when all of them are in this file. */
function argumentsOf(name: AstNode, context: RuleContext): readonly AstNode[] | undefined {
  const { node: fn, name: param } = findVariable(name, context)?.defs?.[0] ?? {};
  const index = param === undefined ? -1 : (fn?.params?.indexOf(param) ?? -1);
  if (fn?.type !== "FunctionDeclaration" || index < 0 || fn.id == null) return undefined;
  if (fn.parent?.type.startsWith("Export") === true) return undefined;
  const uses = (findVariable(fn.id, context)?.references ?? []).map(({ identifier }) => identifier);
  const passed = uses.map((use) =>
    use.parent?.type === "CallExpression" && use.parent.callee === use ? use.parent.arguments?.[index] : undefined,
  );
  return passed.length > 0 && passed.every((argument) => argument !== undefined && argument.type !== "SpreadElement")
    ? passed.filter((argument) => argument !== undefined)
    : undefined;
}

/** Every value that a `let` gets: `let path = "/"; if (isSafe) path = url.pathname;`. */
function valuesOf(name: AstNode, context: RuleContext): readonly AstNode[] | undefined {
  const variable = findVariable(name, context);
  const declared = variable?.defs?.[0]?.node;
  if (variable === undefined || declared?.type !== "VariableDeclarator" || declared.id?.type !== "Identifier") {
    return undefined;
  }
  const writes = variable.references.filter((ref) => ref.init !== true && ref.isWrite?.() === true);
  const values = writes.map(({ identifier: { parent } }) => {
    return parent?.type === "AssignmentExpression" && parent.operator === "=" ? parent.right : undefined;
  });
  return writes.length > 0 && values.every(isAstNode) ? [declared.init, ...values].filter(isAstNode) : undefined;
}

/**
 * The parts that decide the site in what a function of this file returns, in what its callers pass on, or in what a
 * `let` gets.
 */
function tracedHostParts(target: AstNode, context: RuleContext): readonly AstNode[] | undefined {
  const passed = target.type === "CallExpression" ? returnsOf(target, context) : argumentsOf(target, context);
  const from = passed ?? valuesOf(target, context);
  if (from === undefined || from.length === 0) return undefined;
  const parts = from.flatMap((part) => hostParts(part, context));
  // A `let` that gets `session.get("returnTo")`: its own name says as much as the call. `routes.home` has a name itself.
  const isOpenLet =
    passed === undefined &&
    parts.some((part) => part.type !== "MemberExpression" && originOf(part, context) !== "fixed");
  return isOpenLet ? [target, ...parts] : parts;
}

/** `if (!ORIGINS.has(url.origin)) return` checked where the whole URL goes. */
function isKnownSite(url: AstNode, context: RuleContext): boolean {
  return URL_HOSTS.some((part) => isChecked(url, context, [part]));
}

/**
 * The parts of a URL that decide which site it opens: `base` in `${base}/teams`, and `name` in `/${name}`, where a
 * leading slash makes another host. `https://example.com/${id}` has none, and neither has the request's own URL.
 */
export function hostParts(node: AstNode | null | undefined, context: RuleContext): readonly AstNode[] {
  if (!isAstNode(node) || isCheckedUrl(node, context) || isCheckedPath(node, context)) return [];
  if (isKnownSite(node, context)) return [];
  const isOutermost = found === undefined;
  found ??= { asUrl: new Map(), asSite: new Map() };
  try {
    return [...writtenHosts(node, context), ...madeHostParts(node, context)];
  } finally {
    if (isOutermost) found = undefined;
  }
}

/** `http` and `https` in `url.href.replace("http:", "https:")`, which stays on the site. */
function changesScheme(call: AstNode): boolean {
  const isReplace = getMemberPropertyName(unwrapExpression(call.callee)) === "replace";
  return isReplace && call.arguments?.every((part) => /^https?:/.test(getStringValue(part) ?? "")) === true;
}

/** The same for what a value was made from. */
function madeHostParts(node: AstNode, context: RuleContext): readonly AstNode[] {
  const target = resolveConstExpr(node, context);
  if (target === undefined || getStringValue(target) !== undefined) return [];
  return once(found?.asUrl, target, () => targetHostParts(node, target, context));
}

function targetHostParts(node: AstNode, target: AstNode, context: RuleContext): Parts {
  if (target.type === "TemplateLiteral") return templateHostParts(target, context);
  if (target.type === "BinaryExpression" && target.operator === "+") return sumHostParts(target, context);
  if (target.type === "ConditionalExpression" && isAstNode(target.consequent)) {
    return [...hostParts(target.consequent, context), ...hostParts(target.alternate, context)];
  }
  if (target.type === "LogicalExpression") {
    return [...hostParts(target.left, context), ...hostParts(target.right, context)];
  }
  if (target.type === "NewExpression" && getIdentifierName(target.callee) === "URL") {
    return newUrlHostParts(target.arguments ?? [], context);
  }
  const callee = target.type === "CallExpression" ? unwrapExpression(target.callee) : target;
  const member = getMemberPropertyName(callee) ?? getIdentifierName(target) ?? "";
  if (member === "origin") {
    // `new URL(next).origin` is the site of `next`. Any other is the request's own, or one that was asked about.
    const { owner } = partOf(callee, context);
    if (resolveConstExpr(owner, context)?.type === "NewExpression") return hostParts(owner, context);
    // `let origin = req.headers.origin; if (!origin) origin = SITE;`, and what `back(origin)` passes on.
    const passed = owner == null ? tracedHostParts(target, context) : undefined;
    if (passed !== undefined) return passed;
    // A browser fills in the `Origin` header, and whoever wrote the link the one in `req.query.origin`.
    return nameOf(owner) !== "headers" && originOf(target, context) === "request" ? [target] : [];
  }
  const isText = URL_TEXTS.has(member) || (target.type === "CallExpression" && changesScheme(target));
  if (isText && callee?.type === "MemberExpression") return hostParts(callee.object, context);
  const traced = tracedHostParts(target, context);
  if (traced !== undefined) return traced;
  // `const { redirectPath } = await read(c)`: the name says as much as what it holds.
  const named = unwrapExpression(node);
  return named === undefined || named === target ? [target] : [named, target];
}

/** True when the file shows that any text can get into the part of a URL that picks the site. */
export function letsPickHost(node: AstNode | null | undefined, context: RuleContext): boolean {
  return hostParts(node, context).some((part) => letsAnyTextIn(part, context));
}
