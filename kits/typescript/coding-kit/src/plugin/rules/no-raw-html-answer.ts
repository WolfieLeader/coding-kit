import {
  closest,
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  importedName,
  isAstNode,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { originOf } from "../origin.ts";

/** Express says that the text of `res.send(text)` is HTML, and a browser guesses it for `res.end(text)`. */
const ANSWER_METHODS = new Set(["end", "send", "write"]);
const ANSWER_NAMES = new Set(["res", "response"]);

/** `res` in `res.status(404).type("html").send(text)`. */
function answerName(callee: AstNode | undefined): string | undefined {
  let owner = unwrapExpression(callee?.object);
  while (owner?.type === "CallExpression") owner = unwrapExpression(unwrapExpression(owner.callee)?.object);
  return getIdentifierName(owner);
}

/** The names that a text or an object is made of: `page` in `page + "</p>"`, and `headers` in `{ headers }`. */
function namesIn(node: AstNode | null | undefined): readonly AstNode[] {
  const target = unwrapExpression(node);
  if (target?.type === "Identifier") return [target];
  if (target?.type === "BinaryExpression") return [target.left, target.right].flatMap(namesIn);
  if (target?.type === "TemplateLiteral") return (target.expressions ?? []).flatMap(namesIn);
  return (target?.properties ?? []).flatMap(({ value }) => (isAstNode(value) ? namesIn(value) : []));
}

/**
 * The texts in a value, and in the lines that put something into its names: `headers = new Headers()`,
 * `headers.set("content-type", …)`. Only what stands in quotes: `Record<string, unknown>` is no tag.
 */
function textsOf(node: AstNode | undefined, context: RuleContext): string {
  const uses = namesIn(node).flatMap((name) => findVariable(name, context)?.references ?? []);
  const lines = uses
    .map(({ identifier }) => closest(identifier, ({ type }) => /Statement$|Function|^VariableDeclarator$/.test(type)))
    .filter((line) => line?.type === "ExpressionStatement" || line?.type === "VariableDeclarator");
  const texts: string[] = [];
  for (const part of [node, ...lines]) {
    walkAst(part, ({ value, quasis = [] }) => {
      if (typeof value === "string") texts.push(value);
      texts.push(...quasis.map((quasi) => quasi.value.raw));
    });
  }
  return texts.join("\n");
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
    const showsRequest = (text: AstNode | undefined): boolean => originOf(text, context, "html") === "request";
    /** Whether the code writes a tag into the text, or says elsewhere that the text is HTML. */
    const mentions = (node: AstNode | undefined, word: RegExp): boolean => word.test(textsOf(node, context));
    return {
      NewExpression(node) {
        const [text, options] = node.arguments ?? [];
        if (getIdentifierName(unwrapExpression(node.callee)) !== "Response" || options === undefined) return;
        if (showsRequest(text) && mentions(options, /text\/html/i)) context.report({ node, messageId: "rawAnswer" });
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        const [text] = node.arguments ?? [];
        const method = getMemberPropertyName(callee) ?? "";
        const isAnswer = ANSWER_METHODS.has(method) && ANSWER_NAMES.has(answerName(callee) ?? "");
        const { from, name } = importedName(callee, context) ?? {};
        const isRaw = from === "hono/html" && name === "raw";
        if (method !== "html" && !isRaw && !isAnswer) return;
        // `res.send({ q })` answers with JSON.
        if (isAnswer && resolveConstExpr(text, context)?.type === "ObjectExpression") return;
        if (showsRequest(text) && (!isAnswer || mentions(text, /<[a-z!/]/i)))
          context.report({ node, messageId: "rawAnswer" });
      },
    };
  },
};
