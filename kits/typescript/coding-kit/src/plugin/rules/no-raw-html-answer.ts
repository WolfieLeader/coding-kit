import {
  closest,
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  importedName,
  isAstNode,
  nameOf,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { originOf } from "../origin.ts";
import { calledFunction } from "../url-host.ts";

/** Express says that the text of `res.send(text)` is HTML, and a browser guesses it for `res.end(text)`. */
const ANSWER_METHODS = new Set(["end", "send", "write"]);
const ANSWER_NAMES = new Set(["res", "response"]);

/** `res` in `res.status(404).type("html").send(text)`. */
function answerName(callee: AstNode | undefined): string | undefined {
  let owner = unwrapExpression(callee?.object);
  while (owner?.type === "CallExpression") owner = unwrapExpression(unwrapExpression(owner.callee)?.object);
  return getIdentifierName(owner);
}

/** `res.type("txt")` before `.send(text)`: a browser shows it as text. */
function isPlainText(callee: AstNode | undefined): boolean {
  const call = unwrapExpression(callee?.object);
  if (call?.type !== "CallExpression") return false;
  const before = unwrapExpression(call.callee);
  const type = /^(?:contentType|type)$/.test(nameOf(before) ?? "") ? getStringValue(call.arguments?.[0]) : undefined;
  return type === undefined ? isPlainText(before) : !/htm|svg|xml/i.test(type);
}

/** The names that a text or an object is made of: `page` in `page + "</p>"`, `out` in `out.join("")`, `headers` in `{ headers }`. */
function namesIn(node: AstNode | null | undefined): readonly AstNode[] {
  const target = unwrapExpression(node);
  if (target?.type === "Identifier") return [target];
  if (target?.type === "CallExpression") return namesIn(unwrapExpression(target.callee)?.object);
  if (target?.type === "BinaryExpression") return [target.left, target.right].flatMap(namesIn);
  if (target?.type === "TemplateLiteral") return (target.expressions ?? []).flatMap(namesIn);
  return (target?.properties ?? []).flatMap(({ value }) => (isAstNode(value) ? namesIn(value) : []));
}

/**
 * The texts in a value, in the lines that put something into its names (`headers = new Headers()`,
 * `headers.set("content-type", …)`), and in the functions of this file that make it. Only what stands in quotes:
 * `Record<string, unknown>` is no tag.
 */
function textsOf(node: AstNode | undefined, context: RuleContext): string {
  const uses = namesIn(node).flatMap((name) => findVariable(name, context)?.references ?? []);
  const lines = uses
    .map(({ identifier }) => closest(identifier, ({ type }) => /Statement$|Function|^VariableDeclarator$/.test(type)))
    // `(item) => (html += "<li>")`.
    .map((line) => (isAstNode(line?.body) ? unwrapExpression(line.body) : line))
    .filter((line) =>
      /^(?:AssignmentExpression|CallExpression|ExpressionStatement|VariableDeclarator)$/.test(line?.type ?? ""),
    );
  const texts: string[] = [];
  const functions = new Set<AstNode>();
  const read = (part: AstNode | undefined): void => {
    walkAst(part, (inner) => {
      if (typeof inner.value === "string") texts.push(inner.value);
      texts.push(...(inner.quasis ?? []).map(({ value }) => value.raw));
      const called = inner.type === "CallExpression" ? calledFunction(inner, context) : undefined;
      if (called === undefined || functions.has(called)) return;
      functions.add(called);
      read(called);
    });
  };
  for (const part of [node, ...lines]) read(part);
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
        if (isAnswer && (isPlainText(callee) || resolveConstExpr(text, context)?.type === "ObjectExpression")) return;
        if (showsRequest(text) && (!isAnswer || mentions(text, /<[a-z!/]/i)))
          context.report({ node, messageId: "rawAnswer" });
      },
    };
  },
};
