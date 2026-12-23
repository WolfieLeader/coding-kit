import {
  getIdentifierName,
  getMemberPropertyName,
  importedName,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { originOf } from "../origin.ts";

/** Express says that the text of `res.send(text)` is HTML, and a browser guesses it for `res.end(text)`. */
const ANSWER_METHODS = new Set(["end", "send", "write"]);
const ANSWER_NAMES = new Set(["res", "response"]);

/** Whether a text holds a part of the request as it came. */
function showsRequest(text: AstNode | null | undefined, context: RuleContext): boolean {
  const target = resolveConstExpr(text, context);
  if (target?.type === "TemplateLiteral")
    return target.expressions?.some((part) => showsRequest(part, context)) === true;
  if (target?.type === "BinaryExpression" && target.operator === "+") {
    return showsRequest(target.left, context) || showsRequest(target.right, context);
  }
  return originOf(text, context, "html") === "request";
}

export const noRawHtmlAnswer: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a page that shows a part of the request as it came: text joined into `c.html`, `res.send` or `new Response` with `text/html`, and Hono's `raw`.",
    },
    messages: {
      rawAnswer:
        "This page shows a part of the request as it came, so a link can put a script into it that runs as your site (XSS). Escape it: Hono's `html` tag and JSX do, and so does any template engine.",
    },
    schema: [],
  },
  create(context) {
    /** Whether the code writes a tag into the text, or says elsewhere that the text is HTML. */
    const mentions = (node: AstNode | undefined, word: RegExp): boolean =>
      word.test(context.sourceCode.getText(resolveConstExpr(node, context)));
    return {
      NewExpression(node) {
        const [text, options] = node.arguments ?? [];
        if (getIdentifierName(unwrapExpression(node.callee)) !== "Response" || options === undefined) return;
        if (mentions(options, /text\/html/i) && showsRequest(text, context))
          context.report({ node, messageId: "rawAnswer" });
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        const [text] = node.arguments ?? [];
        const method = getMemberPropertyName(callee) ?? "";
        const isAnswer = ANSWER_METHODS.has(method) && ANSWER_NAMES.has(getIdentifierName(callee?.object) ?? "");
        const { from, name } = importedName(callee, context) ?? {};
        const isRaw = from === "hono/html" && name === "raw";
        const isPage = method === "html" || isRaw || (isAnswer && mentions(text, /<[a-z!/]/i));
        if (isPage && showsRequest(text, context)) context.report({ node, messageId: "rawAnswer" });
      },
    };
  },
};
