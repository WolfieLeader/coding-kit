import {
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  nameOf,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { isChecked, REQUEST_NAMES } from "../origin.ts";

const HOST_HEADERS = new Set(["host", "x-forwarded-host", "x-forwarded-server", "x-original-host"]);
const HEADER_READS = new Set(["get", "header"]);
/** Calls that show the link to someone else than the visitor who sent the header. */
const SENDS = /mail|html|invit|message|notif|send|sms/i;

/** `host` from `const { host } = req.headers`. */
function isTakenFromHeaders(target: AstNode, context: RuleContext): boolean {
  const { node: declared, name } = findVariable(target, context)?.defs?.[0] ?? {};
  const property = declared?.id?.type === "ObjectPattern" ? name?.parent : undefined;
  const key = getPropertyName(property?.key, property?.computed) ?? "";
  return HOST_HEADERS.has(key.toLowerCase()) && getMemberPropertyName(unwrapExpression(declared?.init)) === "headers";
}

/** `c.req.header("host")`, `(await headers()).get("host")`, `req.headers.host` and `req.hostname`. */
function readsHost(node: AstNode | null | undefined, context: RuleContext, seen = new Set<AstNode>()): boolean {
  if (node != null && isChecked(node, context)) return false;
  const target = resolveConstExpr(node, context);
  // `var url = url || …` leads back to itself.
  if (target === undefined || seen.has(target) || isChecked(target, context)) return false;
  seen.add(target);
  if (target.type === "LogicalExpression")
    return [target.left, target.right].some((side) => readsHost(side, context, seen));
  if (target.type === "Identifier") return isTakenFromHeaders(target, context);
  if (target.type === "CallExpression") {
    const isRead = HEADER_READS.has(getMemberPropertyName(unwrapExpression(target.callee)) ?? "");
    return isRead && HOST_HEADERS.has(getStringValue(target.arguments?.[0])?.toLowerCase() ?? "");
  }
  const name = getMemberPropertyName(target)?.toLowerCase() ?? "";
  const owner = unwrapExpression(target.object);
  if (getMemberPropertyName(owner) === "headers") return HOST_HEADERS.has(name);
  return name === "hostname" && REQUEST_NAMES.has(getIdentifierName(owner) ?? "");
}

/** `res.status(201).send({ url })` answers the visitor who sent the header. A page can be kept, and shown to others. */
function answersVisitor(call: AstNode): boolean {
  let owner = unwrapExpression(call.callee);
  while (owner?.type === "CallExpression" || owner?.type === "MemberExpression") {
    owner = unwrapExpression(owner.type === "CallExpression" ? owner.callee : owner.object);
  }
  const [answer] = call.arguments ?? [];
  return /^(?:reply|res|response)$/.test(getIdentifierName(owner) ?? "") && answer?.type === "ObjectExpression";
}

/** What the text before a value ends in: `://` in `req.protocol + "://"` and in `` `${protocol}://` ``. */
function endOf(text: AstNode | null | undefined): string | undefined {
  const target = unwrapExpression(text);
  if (target?.type === "BinaryExpression") return endOf(target.right);
  return target?.type === "TemplateLiteral" ? target.quasis?.at(-1)?.value.raw : getStringValue(target);
}

/** Whether the link carries a secret, or goes into a message or a page: `await mail(link)`, also through a const. */
function reachesOthers(text: AstNode, context: RuleContext, seen = new Set<AstNode>()): boolean {
  if (seen.has(text)) return false;
  seen.add(text);
  const { parent } = text;
  const whole = parent != null && /^(?:BinaryExpression|TemplateLiteral)$/.test(parent.type) ? parent : text;
  if (/[?&](?:code|key|otp|token)=/i.test(context.sourceCode.getText(whole))) return true;
  for (let at: AstNode | null | undefined = text; at != null && !/Statement$|Function/.test(at.type); at = at.parent) {
    const taken =
      at.type === "CallExpression" ? at.callee : at.type === "TaggedTemplateExpression" ? at.tag : undefined;
    if (at !== text && SENDS.test(nameOf(taken) ?? "") && !answersVisitor(at)) return true;
    if (at.type !== "VariableDeclarator" || at.id == null || seen.has(at)) continue;
    seen.add(at);
    const uses = (findVariable(at.id, context)?.references ?? []).filter(({ init }) => init !== true);
    return uses.some(({ identifier }) => reachesOthers(identifier, context, seen));
  }
  return false;
}

export const noHostHeaderLink: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a link in a message or a page whose site comes from the request's own `Host` or `X-Forwarded-Host` header; take the address of your site from the config.",
    },
    messages: {
      hostInLink:
        "Whoever sends the request writes this header, so they pick the site that the link opens: a reset link then takes its token to them. Take your address from the config, or check the host against your list first.",
    },
    schema: [],
  },
  create(context) {
    const check = (whole: AstNode, before: string | undefined, host: AstNode | null | undefined): void => {
      if (before?.endsWith("://") !== true || !readsHost(host, context)) return;
      let text = whole;
      while (text.parent?.type === "BinaryExpression" && text.parent.operator === "+") text = text.parent;
      if (reachesOthers(text, context)) context.report({ node: host ?? whole, messageId: "hostInLink" });
    };
    return {
      TemplateLiteral(node) {
        for (const [index, host] of (node.expressions ?? []).entries()) {
          check(node, node.quasis?.[index]?.value.raw, host);
        }
      },
      // `"https://" + req.headers.host + "/reset"`.
      BinaryExpression(node) {
        if (node.operator === "+") check(node, endOf(node.left), node.right);
      },
    };
  },
};
