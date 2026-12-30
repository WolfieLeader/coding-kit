import {
  calledFunction,
  closest,
  enclosingFunction,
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

/** Express says that the text of `res.send(text)` is HTML, and a browser guesses it for `res.end(text)`. */
const ANSWER_METHODS = new Set(["end", "send", "write"]);
const ANSWER_NAMES = new Set(["res", "response"]);

const RESPONSES = new Set(["NextResponse", "Response"]);
/** What a browser reads as a page, with the scripts in it. */
const PAGE_TYPE = /text\/html|application\/xhtml\+xml|image\/svg\+xml/i;
/** Hono's answers whose type is in their headers: `c.body(text, 200, { "content-type": "text/html" })`. */
const TYPED_ANSWERS = new Set(["body", "newResponse"]);
const HONO_CONTEXTS = new Set(["c", "context", "ctx"]);

/** `res` in `res.status(404).type("html").send(text)`. */
function answerName(callee: AstNode | undefined): string | undefined {
  let owner = unwrapExpression(callee?.object);
  while (owner?.type === "CallExpression") owner = unwrapExpression(unwrapExpression(owner.callee)?.object);
  return getIdentifierName(owner);
}

/** `txt` in `res.type("txt")` and in `reply.header("content-type", "txt")`. */
function typeIn(call: AstNode): string | undefined {
  const [first, second] = call.arguments ?? [];
  const name = nameOf(unwrapExpression(call.callee)) ?? "";
  if (/^(?:contentType|type)$/.test(name)) return getStringValue(first);
  const isType = /^(?:header|set|setHeader)$/.test(name) && getStringValue(first)?.toLowerCase() === "content-type";
  return isType ? getStringValue(second) : undefined;
}

/** The type that the calls before `.send(text)` give the answer. */
function typeBefore(callee: AstNode | undefined): string | undefined {
  const call = unwrapExpression(callee?.object);
  if (call?.type !== "CallExpression") return undefined;
  return typeIn(call) ?? typeBefore(unwrapExpression(call.callee));
}

const isPageType = (type: string): boolean => /htm|svg|xml/i.test(type);

/** Whether a line of the same function, such as `res.type("txt");`, makes the answer something else than a page. */
function isTypedElsewhere(node: AstNode): boolean {
  let isOther = false;
  walkAst(enclosingFunction(node), (part) => {
    const type = part.type === "CallExpression" ? typeIn(part) : undefined;
    isOther ||= type !== undefined && !isPageType(type);
    return !isOther;
  });
  return isOther;
}

/** `req.query.q` and `` `No page ${req.params.name}` `` are texts. `req.body` can be an object, which goes out as JSON. */
function isText(node: AstNode | undefined, context: RuleContext): boolean {
  const target = resolveConstExpr(node, context);
  if (target?.type === "LogicalExpression") return isText(target.left ?? undefined, context);
  if (target?.type === "TemplateLiteral") return true;
  if (target?.type === "BinaryExpression") return target.operator === "+";
  const owner = unwrapExpression(target?.object);
  return target?.type === "MemberExpression" && /^(?:params|query)$/.test(getMemberPropertyName(owner) ?? "");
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
        "Refuse a page that shows a part of the request as it came: text joined into `c.html`, `res.send` or `new Response` with the type of a page, and Hono's `raw`.",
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
        const made = unwrapExpression(node.callee);
        const name = importedName(made, context)?.name ?? getIdentifierName(made) ?? "";
        if (!RESPONSES.has(name) || options === undefined) return;
        if (showsRequest(text) && mentions(options, PAGE_TYPE)) context.report({ node, messageId: "rawAnswer" });
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        const [text, , headers] = node.arguments ?? [];
        const method = getMemberPropertyName(callee) ?? "";
        const isAnswer = ANSWER_METHODS.has(method) && ANSWER_NAMES.has(answerName(callee) ?? "");
        const { from, name } = importedName(callee, context) ?? {};
        const isRaw = from === "hono/html" && name === "raw";
        const isTyped =
          (TYPED_ANSWERS.has(method) && HONO_CONTEXTS.has(answerName(callee) ?? "") && mentions(headers, PAGE_TYPE)) ||
          (method === "send" && answerName(callee) === "reply" && isPageType(typeBefore(callee) ?? ""));
        if (method !== "html" && !isRaw && !isAnswer && !isTyped) return;
        // `res.send({ q })` answers with JSON.
        if (
          isAnswer &&
          (!isPageType(typeBefore(callee) ?? "html") || resolveConstExpr(text, context)?.type === "ObjectExpression")
        )
          return;
        // Express answers with `text/html` when nothing says what the text is.
        const isPage = (): boolean =>
          mentions(text, /<[a-z!/]/i) || (method === "send" && isText(text, context) && !isTypedElsewhere(node));
        if (showsRequest(text) && (!isAnswer || isPage())) context.report({ node, messageId: "rawAnswer" });
      },
    };
  },
};
