import {
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  resolveAllStaticStringValues,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

// Properties whose setter parses the value as HTML into the page.
const HTML_PROPERTIES = new Set(["innerHTML", "outerHTML", "srcdoc"]);
// Methods that parse an argument as HTML, and which argument it is. `setHTML` and `parseHTML` sanitize first.
const HTML_METHOD_ARGUMENT: ReadonlyMap<string, number> = new Map([
  ["insertAdjacentHTML", 1],
  ["createContextualFragment", 0],
  ["setHTMLUnsafe", 0],
  ["parseHTMLUnsafe", 0],
]);
const DOCUMENT_WRITES = new Set(["write", "writeln"]);
const DOCUMENT_PROPERTIES = new Set(["document", "contentDocument"]);

function isStatic(node: AstNode | null | undefined, context: RuleContext): boolean {
  return resolveAllStaticStringValues(node, context) !== undefined;
}

/** `document`, `window.document`, `frame.contentWindow.document` or `frame.contentDocument`. */
function isDocument(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (getIdentifierName(target) === "document") return true;
  return DOCUMENT_PROPERTIES.has(getMemberPropertyName(target) ?? "");
}

export const noRawHtmlSinks: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse DOM APIs that parse a string as HTML (`innerHTML`, `outerHTML`, `srcdoc`, `insertAdjacentHTML`, `document.write`, `createContextualFragment`, `setHTMLUnsafe`, `parseHTMLUnsafe`) unless the string is static.",
    },
    messages: {
      rawHtml:
        "`{{name}}` parses its value as HTML, so markup or script in a dynamic value runs in the page (XSS). Set text with `textContent` and build elements with `createElement` and `append`; HTML you must render goes through DOMPurify in one module, which lifts this rule with `override({ files, rules, reason })`.",
    },
    schema: [],
  },
  create(context) {
    const report = (node: AstNode, name: string): void => {
      context.report({ node, messageId: "rawHtml", data: { name } });
    };

    return {
      AssignmentExpression(node) {
        const target = unwrapExpression(node.left);
        const name = getMemberPropertyName(target);
        if (name === undefined || !HTML_PROPERTIES.has(name)) return;
        // `el.innerHTML += "<hr>"` appends static markup; the existing content was parsed before.
        if (!isStatic(node.right, context)) report(node, name);
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);
        if (method === undefined) return;
        const args = node.arguments ?? [];

        const index = HTML_METHOD_ARGUMENT.get(method);
        if (index !== undefined) {
          const html = args[index];
          if (html !== undefined && !isStatic(html, context)) report(node, `${method}()`);
          return;
        }
        if (DOCUMENT_WRITES.has(method)) {
          if (isDocument(callee.object) && args.some((arg) => !isStatic(arg, context))) {
            report(node, `document.${method}()`);
          }
          return;
        }
        if (method === "setAttribute" && getStringValue(resolveConstExpr(args[0], context)) === "srcdoc") {
          if (args[1] !== undefined && !isStatic(args[1], context)) report(node, "srcdoc");
        }
      },
    };
  },
};
