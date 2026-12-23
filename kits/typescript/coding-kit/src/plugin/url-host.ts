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
import { isChecked, isGuarded, letsAnyTextIn, originOf, REQUEST_NAMES, textOf } from "./origin.ts";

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

/** `next` in `${origin}${next}`. Only a request puts more than a path there: `fetch(BASE + path)` is how a client is built. */
function gluedParts(node: AstNode | null | undefined, context: RuleContext): readonly AstNode[] {
  const target = unwrapExpression(node);
  if (target?.type === "ConditionalExpression" && isAstNode(target.consequent)) {
    return [...gluedParts(target.consequent, context), ...gluedParts(target.alternate, context)];
  }
  const start = target?.type === "TemplateLiteral" ? target.quasis?.[0]?.value.cooked : undefined;
  if (start?.startsWith("?") === true || AFTER_PATH.has(getMemberPropertyName(target) ?? "")) return [];
  if (isRequestPath(target)) return [];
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

/**
 * `location.href = url.href` past a check of `url.host` alone: in a browser, `javascript://example.com/%0aalert(1)`
 * has the right host and runs code. A server's redirect can't do that.
 */
export function mayRunCode(target: AstNode, context: RuleContext): boolean {
  const callee = target.type === "CallExpression" ? unwrapExpression(target.callee) : target;
  const url = URL_TEXTS.has(getMemberPropertyName(callee) ?? "") ? callee?.object : target;
  const isPast = (part: string): boolean => isAstNode(url) && isChecked(url, context, [part]);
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

const HOST_HEADERS = new Set(["host", "x-forwarded-host", "x-forwarded-server", "x-original-host"]);

/** `host` from `const { host } = req.headers`. */
function isTakenFromHeaders(target: AstNode, context: RuleContext): boolean {
  const { node: declared, name } = findVariable(target, context)?.defs?.[0] ?? {};
  const property = declared?.id?.type === "ObjectPattern" ? name?.parent : undefined;
  const key = getPropertyName(property?.key, property?.computed) ?? "";
  return HOST_HEADERS.has(key.toLowerCase()) && getMemberPropertyName(unwrapExpression(declared?.init)) === "headers";
}

/** `c.req.header("host")`, `(await headers()).get("host")`, `req.headers.host` and `req.hostname`. */
export function readsHost(node: AstNode | null | undefined, context: RuleContext, seen = new Set<AstNode>()): boolean {
  if (node != null && isChecked(node, context)) return false;
  const target = resolveConstExpr(node, context);
  // `var url = url || …` leads back to itself.
  if (target === undefined || seen.has(target) || isChecked(target, context)) return false;
  seen.add(target);
  if (target.type === "LogicalExpression")
    return [target.left, target.right].some((side) => readsHost(side, context, seen));
  if (target.type === "Identifier") return isTakenFromHeaders(target, context);
  if (target.type === "CallExpression") {
    const callee = unwrapExpression(target.callee);
    const method = getMemberPropertyName(callee);
    // `searchParams.get("host")` is no header.
    const owner = context.sourceCode.getText(resolveConstExpr(callee?.object, context));
    const isRead = method === "header" || (method === "get" && /^req(?:uest)?$|headers?\b/i.test(owner));
    return isRead && HOST_HEADERS.has(getStringValue(target.arguments?.[0])?.toLowerCase() ?? "");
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

/** What is read for one answer: the parts of a function or a `let` count once, however often the code uses it. */
const reading = new Set<AstNode>();

/** `url.hostname.slice(4)`, written back into the same `url`: its site is still what the URL was made with. */
function isOwnHost(value: AstNode, url: AstNode, context: RuleContext): boolean {
  let part = unwrapExpression(value);
  while (part?.type === "CallExpression") {
    if (part.arguments?.some((argument) => originOf(argument, context) === "request") === true) return false;
    part = unwrapExpression(unwrapExpression(part.callee)?.object);
  }
  return SITE_PARTS.test(getMemberPropertyName(part) ?? "") && textOf(part?.object, context) === textOf(url, context);
}

/** `url.host = value` and `url.href = value`, which pick another site after the URL was made. */
function writtenHosts(node: AstNode | null | undefined, context: RuleContext): readonly AstNode[] {
  const url = unwrapExpression(node);
  if (url?.type !== "Identifier") return [];
  return (findVariable(url, context)?.references ?? []).flatMap(({ identifier: { parent } }) => {
    const write = parent?.type === "MemberExpression" ? parent.parent : undefined;
    const value = write?.type === "AssignmentExpression" && write.left === parent ? write.right : undefined;
    const part = getMemberPropertyName(parent) ?? "";
    if (!isAstNode(value) || !SITE_PARTS.test(part)) return [];
    const values = choicesOf(value).filter((one) => !isOwnHost(one, url, context));
    // Every part of a host picks it: `evil.example/` ends the host in `${tenant}.example.com`.
    return part === "href" ? values.flatMap((one) => hostParts(one, context)) : values;
  });
}

/** `forwarded` and `url.host` in `forwarded ?? url.host`. */
function choicesOf(value: AstNode): readonly AstNode[] {
  const { type, left, right } = unwrapExpression(value) ?? value;
  return type === "LogicalExpression" ? [left, right].filter(isAstNode).flatMap(choicesOf) : [value];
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
  const isOutermost = reading.size === 0;
  const parts: AstNode[] = [];
  for (const part of from) {
    if (reading.has(part)) continue;
    reading.add(part);
    parts.push(...hostParts(part, context));
  }
  if (isOutermost) reading.clear();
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

/** What the name `origin` stands for: `const { origin } = new URL(next)`, or `url` in `url.origin`. */
function ownerOfOrigin(target: AstNode, context: RuleContext): AstNode | undefined {
  const callee = target.type === "CallExpression" ? unwrapExpression(target.callee) : target;
  if (callee?.type === "MemberExpression") return callee.object ?? undefined;
  const declared = findVariable(target, context)?.defs?.[0]?.node;
  return declared?.id?.type === "ObjectPattern" ? (declared.init ?? undefined) : undefined;
}

/**
 * The parts of a URL that decide which site it opens: `base` in `${base}/teams`, and `name` in `/${name}`, where a
 * leading slash makes another host. `https://example.com/${id}` has none, and neither has the request's own URL.
 */
export function hostParts(node: AstNode | null | undefined, context: RuleContext): readonly AstNode[] {
  if (!isAstNode(node) || isCheckedUrl(node, context) || isCheckedPath(node, context)) return [];
  return isKnownSite(node, context) ? [] : [...writtenHosts(node, context), ...madeHostParts(node, context)];
}

/** The same for what a value was made from. */
function madeHostParts(node: AstNode, context: RuleContext): readonly AstNode[] {
  const target = resolveConstExpr(node, context);
  if (target === undefined || getStringValue(target) !== undefined) return [];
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
    const owner = ownerOfOrigin(target, context);
    return resolveConstExpr(owner, context)?.type === "NewExpression" ? hostParts(owner, context) : [];
  }
  if (URL_TEXTS.has(member) && callee?.type === "MemberExpression") return hostParts(callee.object, context);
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
