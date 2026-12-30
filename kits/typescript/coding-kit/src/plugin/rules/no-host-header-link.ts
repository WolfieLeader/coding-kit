import {
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  nameOf,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { REQUEST_NAMES } from "../origin.ts";
import { readsHost } from "../url-host.ts";

/** Calls that show the link to someone else than the visitor who sent the header. */
const SENDS = /mail|html|invit|message|notif|send|sms/i;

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

/** `url.searchParams` and `url.pathname` say nothing about the site that `url` was made with. */
const NO_SITE = /^(?:hash|pathname|search|searchParams)$/;

/** Whether the link carries a secret, or goes into a message or a page: `await mail(link)`. */
function reachesOthers(text: AstNode, context: RuleContext): boolean {
  const { parent } = text;
  const whole = parent != null && /^(?:BinaryExpression|TemplateLiteral)$/.test(parent.type) ? parent : text;
  return /[?&](?:code|key|otp|token)=/i.test(context.sourceCode.getText(whole)) || isSentOn(text, context);
}

/** Whether a message or a page gets it, also through a const. */
function isSentOn(text: AstNode, context: RuleContext, seen = new Set<AstNode>()): boolean {
  if (seen.has(text)) return false;
  seen.add(text);
  for (let at: AstNode | null | undefined = text; at != null && !/Statement$|Function/.test(at.type); at = at.parent) {
    const taken =
      at.type === "CallExpression" ? at.callee : at.type === "TaggedTemplateExpression" ? at.tag : undefined;
    if (at !== text && SENDS.test(nameOf(taken) ?? "") && !answersVisitor(at)) return true;
    if (at.parent?.object === at && NO_SITE.test(getMemberPropertyName(at.parent) ?? "")) return false;
    if (at.type !== "VariableDeclarator" || at.id == null || seen.has(at)) continue;
    seen.add(at);
    const uses = (findVariable(at.id, context)?.references ?? []).filter(({ init }) => init !== true);
    return uses.some(({ identifier }) => isSentOn(identifier, context, seen));
  }
  return false;
}

/** `req.url`, which starts with the `Host` header in a handler that takes a `Request`. */
function isRequestUrl(node: AstNode | undefined, context: RuleContext): boolean {
  const target = resolveConstExpr(node, context);
  return getMemberPropertyName(target) === "url" && REQUEST_NAMES.has(nameOf(target?.object) ?? "");
}

/** `NextResponse.redirect(new URL(…))` sends the visitor on who sent the header. */
function sendsVisitorOn(link: AstNode): boolean {
  const call = link.parent;
  return call?.type === "CallExpression" && /^(?:redirect|rewrite)$/.test(nameOf(call.callee) ?? "");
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
      // `new URL(`/reset?token=${token}`, req.url)`.
      NewExpression(node) {
        const [path, base] = node.arguments ?? [];
        if (getIdentifierName(node.callee) !== "URL" || path === undefined || !isRequestUrl(base, context)) return;
        if (!sendsVisitorOn(node) && isSentOn(node, context))
          context.report({ node: base ?? node, messageId: "hostInLink" });
      },
      // `url.host = req.headers.host`.
      AssignmentExpression(node) {
        const place = unwrapExpression(node.left);
        const url = unwrapExpression(place?.object);
        if (!/^host(?:name)?$/.test(getMemberPropertyName(place) ?? "") || url?.type !== "Identifier") return;
        if (!readsHost(node.right, context)) return;
        const uses = (findVariable(url, context)?.references ?? []).filter(({ init }) => init !== true);
        if (uses.some(({ identifier }) => identifier !== url && isSentOn(identifier, context))) {
          context.report({ node, messageId: "hostInLink" });
        }
      },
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
