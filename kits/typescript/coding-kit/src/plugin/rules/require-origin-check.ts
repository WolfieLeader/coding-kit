import {
  enclosingFunction,
  findVariable,
  functionOf,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  isAstNode,
  isPartName,
  isShadowedIdentifier,
  mentionsInCode,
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
/** `example.com` and `https://example.com`, with nothing after them, and not `127.0.0.1`. */
const SITE = /^(?:https?:\/\/)?\.?[a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z][a-z\d-]*$/i;
/** `http://localhost`, with no port yet: `http://localhost.evil.example` starts with it. */
const OPEN_SITE = /^https?:\/\/[a-z\d.-]+$/i;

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

const WINDOWS = new Set(["globalThis", "self", "window"]);
/** What only the code of a worker has, or calls with no window before it. In one, `self` hears only its own program. */
const WORKER_CODE =
  /\b(?:clients\.(?:claim|matchAll)|importScripts|registration\.|skipWaiting|\w*WorkerGlobalScope)\b|(?<!\.)\bpostMessage\(|\bself\.postMessage\(|\blib="webworker"/;
const PAGE_CODE = /\b(?:document|window)\./;
const WORKER_FILE = /(?:^|[\\/._-])(?:sw|[a-z\d]*worker)s?(?:[\\/._-]|$)/i;

/** `window`, `globalThis`, `self`, or nothing at all: `addEventListener("message", …)`. */
function isWindow(node: AstNode | null | undefined, callee: AstNode | undefined, context: RuleContext): boolean {
  const target = unwrapExpression(node ?? callee);
  const name = getIdentifierName(target) ?? "";
  if (target === undefined || (node != null && !WINDOWS.has(name))) return false;
  if (isShadowedIdentifier(context, target, name)) return false;
  // `self` alone is what a worker calls itself, and in a page the rest of the file reads `window` or `document`.
  if (name === "self" && !mentionsInCode(PAGE_CODE, context)) return false;
  return name === "window" || !(WORKER_FILE.test(context.filename) || mentionsInCode(WORKER_CODE, context));
}

/** `typeof event.data` and `+event.data.height` leave a word or a number. `!event.data.off` is an answer, but for a test. */
function leavesNoText(parent: AstNode | null | undefined, isWhole: boolean): boolean {
  return parent?.type === "UnaryExpression" && (parent.operator !== "!" || isWhole || isInTest(parent));
}

/** `!event.data` in `if (!event.data || isOld) return`. */
function isInTest(part: AstNode): boolean {
  const { parent } = part;
  if (parent?.type === "LogicalExpression" || parent?.type === "UnaryExpression") return isInTest(parent);
  return parent?.test === part;
}

/**
 * `event.data === "done"`, `switch (event.data.type)` and `isDone(event.data)`: what was sent only says which of the
 * code's own steps comes next. Also through `const { type } = event.data`.
 */
function isOnlyAsked(data: AstNode, context: RuleContext, seen = new Set<AstNode>()): boolean {
  // `var a = a` leads back to itself.
  if (seen.has(data)) return true;
  seen.add(data);
  let whole = data;
  while (whole.parent?.object === whole || whole.parent?.type === "ChainExpression") whole = whole.parent;
  const { parent } = whole;
  // `if (!event.data) return` and `event.data && event.data.type === "close"`.
  const isThere = parent?.test === whole || (parent?.operator === "&&" && parent.left === whole);
  // The first round asks about all of it: `const isEmpty = !event.data`.
  if (isThere || leavesNoText(parent, whole === data && seen.size === 1)) return true;
  if (parent?.type === "CallExpression")
    return parent.callee !== whole && /^(?:has|is)[A-Z]/.test(nameOf(parent.callee) ?? "");
  if (parent?.type === "VariableDeclarator") {
    const { id } = parent;
    const names = id?.type === "ObjectPattern" ? (id.properties ?? []).map(({ value }) => value) : [id];
    return names.every((name) => {
      const uses = isAstNode(name) ? findVariable(name, context)?.references : undefined;
      return uses?.every(({ init, identifier }) => init === true || isOnlyAsked(identifier, context, seen)) === true;
    });
  }
  if (parent?.type === "SwitchStatement") return true;
  return parent?.type === "BinaryExpression" && /^[!=]==?$/.test(parent.operator ?? "");
}

/** Whether a listener uses the data of a message and never asks who sent it, itself or in a function that gets the event. */
function trustsAnyone(fn: AstNode, context: RuleContext): boolean {
  const [event] = fn.params ?? [];
  const name = getIdentifierName(event);
  const isEvent = (node: AstNode | null | undefined): boolean => {
    return name !== undefined && getIdentifierName(unwrapExpression(node)) === name;
  };
  const found = new Set<string>();
  walkAst(fn, (part) => {
    // `event.origin`, and `origin` in `({ origin, data }) => …` or `const { origin, data } = event`.
    const pattern = part.type === "Property" && part.parent?.type === "ObjectPattern" ? part.parent : undefined;
    const isTaken = pattern !== undefined && (pattern === event || isEvent(pattern.parent?.init));
    const isRead = part.type === "MemberExpression" && isEvent(part.object);
    const word = isRead ? getMemberPropertyName(part) : isTaken ? getPropertyName(part.key) : undefined;
    if (word === "origin" || word === "source") found.add("check");
    const data = isTaken && isAstNode(part.value) ? part.value : part;
    if (word === "data" && !isOnlyAsked(data, context)) found.add("use");
    if (part.type !== "CallExpression") return undefined;
    // A log checks nothing.
    if (/^console\./.test(context.sourceCode.getText(part.callee ?? part))) return false;
    if (part.arguments?.some((value) => isEvent(value)) === true) found.add("check");
    return undefined;
  });
  return found.has("use") && !found.has("check");
}

/** What a const holds that is sent as it is. What `await load(token)` answers is something else. */
const SENT_WHOLE = new Set(["ArrayExpression", "MemberExpression", "ObjectExpression", "TemplateLiteral"]);

function isSentWhole(node: AstNode, context: RuleContext): boolean {
  return SENT_WHOLE.has(node.type) || context.sourceCode.getText(node.callee ?? node) === "JSON.stringify";
}

/** The name of a secret in what is sent: `{ accessToken }`, `{ token: session.token }`, also in a const. */
function secretIn(message: AstNode | undefined, context: RuleContext, seen = new Set<AstNode>()): string | undefined {
  let found: string | undefined;
  walkAst(message, (part) => {
    const name = part.type === "Property" ? getPropertyName(part.key, part.computed) : nameOf(part);
    if (found === undefined && name !== undefined && namesSecret(name)) found = name;
    const held = part.type === "Identifier" && !isPartName(part) ? resolveConstExpr(part, context) : undefined;
    // `const a = { ...a }` leads back to itself.
    if (found === undefined && held !== undefined && held !== part && !seen.has(held) && isSentWhole(held, context)) {
      seen.add(held);
      found = secretIn(held, context, seen);
    }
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
      if (fn !== undefined && trustsAnyone(fn, context)) context.report({ node, messageId: "anyWindow" });
    };
    const checkPart = (node: AstNode, method: string, owner: AstNode | null | undefined): void => {
      const site = resolveStaticString(node.arguments?.[0], context);
      const isOpen = site !== undefined && (SITE.test(site) || (method === "startsWith" && OPEN_SITE.test(site)));
      // `.example.com` with its dot is right at the end of a name, and nowhere else.
      if (!isOpen || (method === "endsWith" && site.startsWith("."))) return;
      if (!isSite(owner, method, context)) return;
      const example = method === "endsWith" ? `evil-${site}` : `${site.replace(/^\./, "www.")}.evil.example`;
      context.report({ node, messageId: "partialHost", data: { method, site, example } });
    };
    return {
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        const method = nameOf(callee) ?? "";
        const owner = callee?.type === "MemberExpression" ? callee.object : undefined;
        const [first, second] = node.arguments ?? [];
        if (owner != null && PART_METHODS.has(method)) checkPart(node, method, owner);
        if (method === "addEventListener" && getStringValue(first) === "message" && isWindow(owner, callee, context)) {
          checkListener(node, second);
        }
        if (method === "postMessage" && isAnyone(second, context)) {
          const name = secretIn(first, context);
          if (name !== undefined) context.report({ node, messageId: "anyReader", data: { name } });
        }
      },
      AssignmentExpression(node) {
        const target = unwrapExpression(node.left);
        if (getMemberPropertyName(target) !== "onmessage" || getIdentifierName(target?.object) === "self") return;
        if (!isWindow(target?.object, undefined, context)) return;
        if (enclosingFunction(node) !== node.right) checkListener(node, node.right);
      },
    };
  },
};
