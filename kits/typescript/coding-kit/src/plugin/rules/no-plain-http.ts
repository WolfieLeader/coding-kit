import {
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  importedName,
  resolveConstExpr,
  resolveStaticString,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const CLIENTS = new Set(["axios", "got", "ky", "undici"]);
const SOCKETS = new Set(["EventSource", "WebSocket"]);
/** The start of an address without encryption, up to the end of its host. */
const PLAIN_ADDRESS = /^(?:http|ws):\/\/(?:[^/?#@]*@)?(\[[^\]]*\]|[^/:?#]+)(?=([/:?#])|$)/i;
/** Names and addresses inside one machine or one network. */
const OWN_NETWORK =
  /^(?:\[.*\]|[^.]*|.*\.(?:arpa|internal|lan|local|localdomain|localhost|test)|(?:0|10|127)(?:\.\d+){3}|(?:169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01]))(?:\.\d+){2})$/i;

/** The text that an address surely starts with, and whether that is all of it. */
function startOf(node: AstNode | undefined, context: RuleContext): { readonly text: string; readonly isAll: boolean } {
  const whole = resolveStaticString(node, context);
  if (whole !== undefined) return { text: whole, isAll: true };
  const target = resolveConstExpr(node, context);
  if (target?.type === "BinaryExpression" && target.operator === "+") {
    const { text, isAll } = startOf(target.left ?? undefined, context);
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

/** `fetch` of the platform, a client's own function (`ky`, `axios.post`), or a socket. */
function opensAddress(node: AstNode, context: RuleContext): boolean {
  const callee = unwrapExpression(node.callee);
  const name = getIdentifierName(callee) ?? "";
  if (node.type === "NewExpression") return SOCKETS.has(name);
  if (CLIENTS.has(importedName(callee, context)?.from ?? "")) return true;
  if (getMemberPropertyName(callee) === "fetch") {
    return getIdentifierName(unwrapExpression(callee?.object)) === "globalThis";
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
      const { text, isAll } = startOf(address, context);
      const [, host, end] = PLAIN_ADDRESS.exec(text) ?? [];
      if (host === undefined || (end === undefined && !isAll) || OWN_NETWORK.test(host)) return;
      const scheme = /^ws/i.test(text) ? "wss://" : "https://";
      context.report({ node: address, messageId: "plainHttp", data: { host, scheme } });
    };
    return { CallExpression: check, NewExpression: check };
  },
};
