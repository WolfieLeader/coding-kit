import {
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getStringValue,
  importedName,
  isAstNode,
  resolveConstExpr,
  resolveStaticString,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const CLIENTS = new Set(["axios", "expo/fetch", "got", "http", "ky", "node:http", "undici"]);
const SOCKETS = new Set(["EventSource", "WebSocket"]);
const PAGES = new Set(["globalThis", "self", "window"]);
/** Where a client keeps the address: `axios({ url })`, `axios.create({ baseURL })` and `ky.create({ prefixUrl })`. */
const ADDRESS_OPTIONS = ["baseURL", "prefixUrl", "url"];
/** The start of an address without encryption, up to the end of its host. */
const PLAIN_ADDRESS = /^(?:http|ws):\/\/(?:[^/?#@]*@)?(\[[^\]]*\]|[^/:?#]+)(?=([/:?#])|$)/i;
/** Names and addresses inside one machine or one network. */
const OWN_NETWORK =
  /^(?:\[(?:::1?|::ffff:(?:0|10|127|169\.254|172|192\.168)\..*|f[cd][\da-f]{2}:.*|fe[89ab][\da-f]:.*)\]|[^.:]*|.*\.(?:arpa|internal|lan|local|localdomain|localhost|svc|test)|(?:0|10|127)(?:\.\d+){3}|(?:169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01]))(?:\.\d+){2})$/i;

/** The text that an address surely starts with, and whether that is all of it. */
function startOf(
  node: AstNode | undefined,
  context: RuleContext,
  seen = new Set<AstNode>(),
): { readonly text: string; readonly isAll: boolean } {
  const whole = resolveStaticString(node, context);
  if (whole !== undefined) return { text: whole, isAll: true };
  const target = resolveConstExpr(node, context);
  // `const url = url + "/"` leads back to itself.
  if (target?.type === "BinaryExpression" && target.operator === "+" && !seen.has(target)) {
    const { text, isAll } = startOf(target.left ?? undefined, context, seen.add(target));
    return { text: isAll ? text + (getStringValue(target.right) ?? "") : text, isAll: false };
  }
  if (target?.type !== "TemplateLiteral") return { text: "", isAll: false };
  let text = target.quasis?.[0]?.value.cooked ?? "";
  for (const [index, part] of (target.expressions ?? []).entries()) {
    const fixed = resolveStaticString(part, context);
    if (fixed === undefined) break;
    text += fixed + (target.quasis?.[index + 1]?.value.cooked ?? "");
  }
  return { text, isAll: false };
}

/** The address itself, or the ones in the options of a client, in `new URL(path, base)` and in `new Request(url)`. */
function addressesIn(node: AstNode, context: RuleContext, seen = new Set<AstNode>()): readonly AstNode[] {
  const made = resolveConstExpr(node, context);
  // `new URL(url, url)`, and half-typed code such as `const url = new URL(url)`.
  if (made === undefined || seen.has(made)) return [];
  seen.add(made);
  if (made.type === "ObjectExpression") {
    return ADDRESS_OPTIONS.map((name) => getObjectProperty(made, name)?.value).filter(isAstNode);
  }
  const isMade = made.type === "NewExpression" && /^(?:Request|URL)$/.test(getIdentifierName(made.callee) ?? "");
  return isMade ? (made.arguments ?? []).slice(0, 2).flatMap((part) => addressesIn(part, context, seen)) : [node];
}

/** `fetch` of the platform, a client's own function (`ky`, `axios.post`), or a socket. */
function opensAddress(node: AstNode, context: RuleContext): boolean {
  const callee = unwrapExpression(node.callee);
  const name = getIdentifierName(callee) ?? "";
  if (node.type === "NewExpression") return SOCKETS.has(name);
  if (CLIENTS.has(importedName(callee, context)?.from ?? "")) return true;
  if (getMemberPropertyName(callee) === "fetch") {
    return PAGES.has(getIdentifierName(unwrapExpression(callee?.object)) ?? "");
  }
  return name === "fetch" && callee !== undefined && (findVariable(callee, context)?.defs?.length ?? 0) === 0;
}

export const noPlainHttp: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a request to another machine over `http://` or `ws://`, where everyone on the way can read and change it. Addresses inside your own network pass.",
    },
    messages: {
      plainHttp:
        "Everyone between here and `{{host}}` can read and change this, tokens and card numbers included. Use `{{scheme}}`.",
    },
    schema: [],
  },
  create(context) {
    const check = (node: AstNode): void => {
      const [address] = node.arguments ?? [];
      if (address === undefined || !opensAddress(node, context)) return;
      for (const part of addressesIn(address, context)) {
        const { text, isAll } = startOf(part, context);
        const [, host, end] = PLAIN_ADDRESS.exec(text) ?? [];
        if (host === undefined || (end === undefined && !isAll) || OWN_NETWORK.test(host)) continue;
        const scheme = /^ws/i.test(text) ? "wss://" : "https://";
        context.report({ node: part, messageId: "plainHttp", data: { host, scheme } });
      }
    };
    return { CallExpression: check, NewExpression: check };
  },
};
