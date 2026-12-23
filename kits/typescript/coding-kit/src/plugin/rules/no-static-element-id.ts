import {
  enclosingFunction,
  getMemberPropertyName,
  isAstNode,
  isStaticString,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

/** What `url(#id)` and `<use href="#id">` point at. The page draws every copy with the first one it finds. */
const SVG_DEFINITIONS = new Set([
  "clipPath",
  "filter",
  "linearGradient",
  "marker",
  "mask",
  "pattern",
  "radialGradient",
  "symbol",
]);

/** A lowercase tag is a DOM element; `<FormattedMessage id>` and `<Form.Field id>` name something else. */
function domTag(element: AstNode | null | undefined): string | undefined {
  const tag = isAstNode(element?.name) ? element.name : undefined;
  return tag?.type === "JSXIdentifier" && typeof tag.name === "string" && /^[a-z]/.test(tag.name)
    ? tag.name
    : undefined;
}

/** True in `rows.map((row) => <li id="row" />)`, which writes the same ID once per row. */
function isPerItem(node: AstNode): boolean {
  const fn = enclosingFunction(node);
  const callee = fn?.parent?.type === "CallExpression" ? unwrapExpression(fn.parent.callee) : undefined;
  return ["flatMap", "map"].includes(getMemberPropertyName(callee) ?? "");
}

export const noStaticElementId: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow a fixed `id` where the page is sure to hold it twice: on an SVG definition (`clipPath`, `mask`, a gradient), which every copy of an icon repeats, and on an element made in `.map()`.",
    },
    messages: {
      staticId:
        "Every copy of this element has the same `id`, so `url(#id)`, `htmlFor` and ARIA references all lead to the first one. Generate a unique ID with `const id = useId()` from React.",
    },
    schema: [],
  },
  create(context) {
    return {
      JSXAttribute(node: AstNode) {
        const isId = isAstNode(node.name) && node.name.type === "JSXIdentifier" && node.name.name === "id";
        const value = isAstNode(node.value) ? node.value : undefined;
        if (!isId || !isStaticString(value?.type === "JSXExpressionContainer" ? value.expression : value)) return;
        const tag = domTag(node.parent);
        if (tag === undefined) return;
        if (SVG_DEFINITIONS.has(tag) || isPerItem(node)) context.report({ node, messageId: "staticId" });
      },
    };
  },
};
