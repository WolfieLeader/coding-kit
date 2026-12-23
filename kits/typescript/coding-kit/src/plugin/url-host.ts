import {
  findVariable,
  FUNCTION_TYPES,
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  isAstNode,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
} from "./ast.ts";
import { isChecked, isGuarded, letsAnyTextIn, originOf } from "./origin.ts";

const TRUSTED_URL_BASE_OWNERS = new Set(["req", "request", "location"]);
const TRUSTED_URL_BASE_PROPS = new Set(["url", "origin"]);
/** Whatever follows one of these picks the site: nothing, `/`, `//` and `https://`. */
const BEFORE_HOST = /^(?:https?:)?\/{0,2}$/;
/** `https://example.com`, with no slash yet: `.evil.com` or `@evil.com` right after it picks another site. */
const OPEN_HOST = /^https?:\/\/[^/?#]+$/;
/** They return the URL that the object holds. */
const URL_TEXTS = new Set(["href", "toString"]);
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

/** `next` in `${origin}${next}`. Only a request puts more than a path there: `fetch(BASE + path)` is how a client is built. */
function gluedParts(node: AstNode | null | undefined, context: RuleContext): readonly AstNode[] {
  const target = unwrapExpression(node);
  if (target?.type === "ConditionalExpression" && isAstNode(target.consequent)) {
    return [...gluedParts(target.consequent, context), ...gluedParts(target.alternate, context)];
  }
  const start = target?.type === "TemplateLiteral" ? target.quasis?.[0]?.value.cooked : undefined;
  if (start?.startsWith("?") === true || AFTER_PATH.has(getMemberPropertyName(target) ?? "")) return [];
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

/** Functions whose results are being read: one that calls itself shows nothing. */
const reading = new Set<AstNode>();

/** `url.host = value` and `url.href = value`, which pick another site after the URL was made. */
function writtenHosts(url: AstNode, context: RuleContext): readonly AstNode[] {
  return (findVariable(url, context)?.references ?? []).flatMap(({ identifier: { parent } }) => {
    const write = parent?.type === "MemberExpression" ? parent.parent : undefined;
    const isWrite = write?.type === "AssignmentExpression" && write.left === parent;
    const isHost = /^(?:host|hostname|href)$/.test(getMemberPropertyName(parent) ?? "");
    return isWrite && isHost && isAstNode(write.right) ? [write.right] : [];
  });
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
  const first = from?.[0];
  if (from === undefined || first === undefined || from.some((part) => reading.has(part))) return undefined;
  for (const part of from) reading.add(part);
  const parts = from.flatMap((part) => hostParts(part, context));
  for (const part of from) reading.delete(part);
  // A `let` that gets `session.get("returnTo")`: its own name says as much as what it holds, as for a const in `hostParts`.
  const isOpenLet = passed === undefined && parts.some((part) => originOf(part, context) !== "fixed");
  return isOpenLet ? [target, ...parts] : parts;
}

/** The parts that decide the site of `url` in `url.href`, with what the code wrote into it after it was made. */
function wholeUrlHostParts(url: AstNode | null | undefined, context: RuleContext): readonly AstNode[] {
  if (!isAstNode(url)) return [];
  const written = writtenHosts(url, context).flatMap((value) => hostParts(value, context));
  // `if (!ORIGINS.has(url.origin)) return` checked where the whole URL goes.
  const isKnown = URL_HOSTS.some((part) => isChecked(url, context, [part]));
  return [...written, ...(isKnown ? [] : hostParts(url, context))];
}

/**
 * The parts of a URL that decide which site it opens: `base` in `${base}/teams`, and `name` in `/${name}`, where a
 * leading slash makes another host. `https://example.com/${id}` has none, and neither has the request's own URL.
 */
export function hostParts(node: AstNode | null | undefined, context: RuleContext): readonly AstNode[] {
  if (isAstNode(node) && (isCheckedUrl(node, context) || isCheckedPath(node, context))) return [];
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
    const made = resolveConstExpr(callee?.object, context);
    return made?.type === "NewExpression" ? hostParts(made, context) : [];
  }
  if (URL_TEXTS.has(member) && callee?.type === "MemberExpression") return wholeUrlHostParts(callee.object, context);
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
