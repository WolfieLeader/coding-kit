import {
  bindingOf,
  closest,
  FUNCTION_TYPES,
  getIdentifierName,
  getMemberPropertyName,
  isAstNode,
  isStaticString,
  unwrapExpression,
  type AstNode,
  type RuleContext,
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

const LOOPS = new Set(["DoWhileStatement", "ForInStatement", "ForOfStatement", "ForStatement", "WhileStatement"]);

/** `rows.map((row) => …)` and `Array.from(rows, (row) => …)`. */
function isItemCallback(fn: AstNode): boolean {
  const callee = fn.parent?.type === "CallExpression" ? unwrapExpression(fn.parent.callee) : undefined;
  const method = getMemberPropertyName(callee) ?? "";
  return ["flatMap", "map"].includes(method) || (method === "from" && getIdentifierName(callee?.object) === "Array");
}

/** What ends a walk out of an element: a component is drawn on its own, and an event draws one at a time. */
function drawsAlone(node: AstNode): boolean {
  if (node.type === "JSXAttribute") return isAstNode(node.name) && /^on[A-Z]/.test(String(node.name.name));
  return FUNCTION_TYPES.has(node.type) && /^[A-Z]/.test(getIdentifierName(node.id ?? bindingOf(node)) ?? "");
}

/** What a loop makes once at most: it ends at a `return`, and `last = <li />` keeps one of them. */
const isKeptOnce = ({ type, left }: AstNode): boolean =>
  type === "ReturnStatement" || (type === "AssignmentExpression" && isAstNode(left) && left.type === "Identifier");

/** True in `rows.map((row) => <li id="row" />)` and in a loop, which write the same ID once per row. */
function isPerItem(node: AstNode): boolean {
  let isOnce = false;
  for (let cur = node.parent; isAstNode(cur) && !drawsAlone(cur); cur = cur.parent) {
    if (isKeptOnce(cur)) isOnce = true;
    if (LOOPS.has(cur.type) && !isOnce) return true;
    if (!FUNCTION_TYPES.has(cur.type)) continue;
    if (isItemCallback(cur)) return true;
    isOnce = false;
  }
  return false;
}

/** `GoogleIcon`, `icons.tsx`: an app draws an icon in many places at once, and most charts in one. */
const DRAWN_OFTEN = /icon|logo|badge|spinner|avatar/i;

function isDrawnOften(node: AstNode, context: RuleContext): boolean {
  if (DRAWN_OFTEN.test(context.filename.split(/[/\\]/).at(-1) ?? "")) return true;
  const named = closest(node, ({ id }) => DRAWN_OFTEN.test(getIdentifierName(id) ?? ""));
  return named !== undefined;
}

export const noStaticElementId: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow a fixed `id` where the page is sure to hold it twice: on an SVG definition (`clipPath`, `mask`, a gradient) in an icon or a logo, which every copy repeats, and on an element made in `.map()` or in a loop.",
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
        if (isPerItem(node) || (SVG_DEFINITIONS.has(tag) && isDrawnOften(node, context))) {
          context.report({ node, messageId: "staticId" });
        }
      },
    };
  },
};
