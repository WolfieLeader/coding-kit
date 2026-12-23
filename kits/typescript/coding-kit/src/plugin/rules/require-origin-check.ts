import {
  enclosingFunction,
  findVariable,
  FUNCTION_TYPES,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  isAstNode,
  isShadowedIdentifier,
  nameOf,
  resolveConstExpr,
  resolveStaticString,
  splitWords,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { namesSecret } from "../sensitive-names.ts";

/** What a part of a site's name says nothing about: `evil-example.com` ends with `example.com`. */
const PART_METHODS = new Set(["endsWith", "includes", "indexOf", "startsWith"]);
const SENDER_WORDS = new Set(["origin", "referer", "referrer"]);
/** `host.includes("youtube.com")` mostly picks a player or a theme. With `endsWith`, the code means one site. */
const HOST_WORDS = new Set(["host", "hostname"]);
const HEADER_READS = new Set(["get", "header"]);
/** `example.com` and `https://example.com`, with nothing after them and no dot before them, and not `127.0.0.1`. */
const SITE = /^(?:https?:\/\/)?[a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z][a-z\d-]*$/i;
const PAGES = new Set(["globalThis", "opener", "parent", "self", "top", "window"]);

/** Whether a value is the site of a request or a URL, by its name: `req.headers.origin`, `new URL(next).hostname`. */
function isSite(node: AstNode | null | undefined, method: string, context: RuleContext): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  const isRead = HEADER_READS.has(nameOf(target.callee) ?? "");
  const name = target.type === "CallExpression" && isRead ? getStringValue(target.arguments?.[0]) : nameOf(target);
  const word = splitWords(name ?? "").at(-1) ?? "";
  if (SENDER_WORDS.has(word) || (method === "endsWith" && HOST_WORDS.has(word)))
    return resolveConstExpr(target, context)?.type !== "ArrayExpression";
  // `const from = new URL(url).hostname`.
  const made = resolveConstExpr(target, context);
  return made !== undefined && made !== target && made.type !== "Identifier" && isSite(made, method, context);
}

/** `window`, or nothing at all: `addEventListener("message", …)`. In a worker, `self` hears only its own program. */
function isWindow(node: AstNode | null | undefined, context: RuleContext): boolean {
  const target = unwrapExpression(node);
  return (
    getIdentifierName(target) === "window" && target !== undefined && !isShadowedIdentifier(context, target, "window")
  );
}

/** A function in place, or one of this file by its name. */
function functionOf(node: AstNode | null | undefined, context: RuleContext): AstNode | undefined {
  const target = resolveConstExpr(node, context);
  const fn = target?.type === "Identifier" ? findVariable(target, context)?.defs?.[0]?.node : target;
  return fn !== undefined && FUNCTION_TYPES.has(fn.type) ? fn : undefined;
}

/** `event.data === "done"` and `isDone(event.data)`: what was sent only says which of the code's own steps comes next. */
function isOnlyAsked(data: AstNode): boolean {
  let whole = data;
  while (whole.parent?.type === "MemberExpression" && whole.parent.object === whole) whole = whole.parent;
  const { parent } = whole;
  if (parent?.type === "CallExpression")
    return parent.callee !== whole && /^(?:has|is)[A-Z]/.test(nameOf(parent.callee) ?? "");
  return parent?.type === "BinaryExpression" && /^[!=]==?$/.test(parent.operator ?? "");
}

/** Whether a listener uses the data of a message and never asks who sent it, itself or in a function that gets the event. */
function trustsAnyone(fn: AstNode): boolean {
  const [event] = fn.params ?? [];
  const name = getIdentifierName(event);
  const parts: AstNode[] = [];
  walkAst(fn, (part) => {
    parts.push(part);
  });
  const isNamed = (part: AstNode, ...words: readonly string[]): boolean => {
    const word = part.type === "MemberExpression" ? getMemberPropertyName(part) : getPropertyName(part.key);
    return word !== undefined && words.includes(word);
  };
  const takesEvent = ({ type, arguments: values }: AstNode): boolean =>
    type === "CallExpression" && values?.some((value) => getIdentifierName(unwrapExpression(value)) === name) === true;
  const mayCheck = parts.some((part) => isNamed(part, "origin", "source") || (name !== undefined && takesEvent(part)));
  return event !== undefined && !mayCheck && parts.some((part) => isNamed(part, "data") && !isOnlyAsked(part));
}

/** The name of a secret in what is sent: `{ accessToken }`, `{ token: session.token }`. */
function secretIn(message: AstNode | undefined): string | undefined {
  let found: string | undefined;
  walkAst(message, (part) => {
    const name = part.type === "Property" ? getPropertyName(part.key, part.computed) : nameOf(part);
    if (found === undefined && name !== undefined && namesSecret(name)) found = name;
    return found === undefined;
  });
  return found;
}

function isAnyone(target: AstNode | undefined, context: RuleContext): boolean {
  const options = resolveConstExpr(target, context);
  const named = options?.type === "ObjectExpression" ? getObjectProperty(options, "targetOrigin")?.value : options;
  return isAstNode(named) && resolveStaticString(named, context) === "*";
}

export const requireOriginCheck: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        'Require the whole origin of a request, a URL or a window message to be compared: no `endsWith("example.com")`, no `message` listener that never looks at `event.origin`, and no secret posted to `*`.',
    },
    messages: {
      partialHost:
        '`{{method}}("{{site}}")` also accepts a site that someone else can register, such as `{{example}}`. Compare the whole `origin` with `===` or a `Set`, or check the `hostname` for `".example.com"` with its dot.',
      anyWindow:
        "Any site that opens or frames this page can send it a message. Compare `event.origin` with yours before you use `event.data`.",
      anyReader: "`*` sends `{{name}}` to whichever site is in that window now. Name the origin that may read it.",
    },
    schema: [],
  },
  create(context) {
    const checkListener = (node: AstNode, listener: AstNode | null | undefined): void => {
      const fn = functionOf(listener, context);
      if (fn !== undefined && trustsAnyone(fn)) context.report({ node, messageId: "anyWindow" });
    };
    const checkPart = (node: AstNode, method: string, owner: AstNode | null | undefined): void => {
      const site = resolveStaticString(node.arguments?.[0], context);
      if (site === undefined || !SITE.test(site) || !isSite(owner, method, context)) return;
      const example = method === "endsWith" ? `evil-${site}` : `${site}.evil.example`;
      context.report({ node, messageId: "partialHost", data: { method, site, example } });
    };
    return {
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        const method = nameOf(callee) ?? "";
        const owner = callee?.type === "MemberExpression" ? callee.object : undefined;
        const [first, second] = node.arguments ?? [];
        if (owner != null && PART_METHODS.has(method)) checkPart(node, method, owner);
        if (method === "addEventListener" && getStringValue(first) === "message" && isWindow(owner, context)) {
          checkListener(node, second);
        }
        if (method === "postMessage" && PAGES.has(nameOf(owner) ?? "") && isAnyone(second, context)) {
          const name = secretIn(first);
          if (name !== undefined) context.report({ node, messageId: "anyReader", data: { name } });
        }
      },
      AssignmentExpression(node) {
        const target = unwrapExpression(node.left);
        if (getMemberPropertyName(target) !== "onmessage" || !isWindow(target?.object, context)) return;
        if (enclosingFunction(node) !== node.right) checkListener(node, node.right);
      },
    };
  },
};
