import { getIdentifierName, getMemberPropertyName, unwrapExpression, type AstNode, type RuleModule } from "../ast.ts";

const NUMERIC_PROP_NAMES = new Set(["length", "size", "count", "total", "index", "offset", "limit"]);
const STANDALONE_NUMERIC_IDENT_RE = /^(?:count|total|num|length|size|index|idx|amount|balance|qty|quantity)$/i;
const CAMEL_NUMERIC_SUFFIX_RE = /(?:Count|Total|Length|Size|Index|Amount|Balance|Qty|Quantity)$/;

const BOOLEAN_NAME_RE = /^(?:is|are|was|has|have|had|can|should|show|will|did|needs?|allow|enable)[A-Z]/;
/** `formattedAmount` is text, and an empty one shows nothing. */
const TEXT_NAME_RE = /^(?:display|formatted)[A-Z]/;
const NUMBER_FUNCTIONS = new Set(["Number", "parseInt", "parseFloat"]);

/** The operands of `a && b && <Comp />` whose value React would render when it is `0`. */
function guards(raw: AstNode | null | undefined): AstNode[] {
  const node = unwrapExpression(raw);
  if (node === undefined) return [];
  return node.type === "LogicalExpression" && node.operator === "&&"
    ? [...guards(node.left), ...guards(node.right)]
    : [node];
}

function isPotentiallyNumericOperand(node: AstNode): boolean {
  if (node.type === "Literal" && typeof node.value === "number") return true;
  if (node.type === "MemberExpression") {
    const prop = getMemberPropertyName(node);
    return prop !== undefined && NUMERIC_PROP_NAMES.has(prop);
  }
  if (node.type === "Identifier") {
    const name = getIdentifierName(node);
    if (name === undefined || BOOLEAN_NAME_RE.test(name) || TEXT_NAME_RE.test(name)) return false;
    return STANDALONE_NUMERIC_IDENT_RE.test(name) || CAMEL_NUMERIC_SUFFIX_RE.test(name);
  }
  if (node.type === "CallExpression") {
    return NUMBER_FUNCTIONS.has(getIdentifierName(unwrapExpression(node.callee)) ?? "");
  }
  if (
    node.type === "BinaryExpression" &&
    (node.operator === "+" ||
      node.operator === "-" ||
      node.operator === "*" ||
      node.operator === "/" ||
      node.operator === "%")
  ) {
    return true;
  }
  return false;
}

export const reactNoLeakedRender: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow potentially numeric left-hand operands (`arr.length`, `count`, `size`) in JSX `{cond && <Comp />}` expressions that leak `0` into rendered HTML.",
    },
    messages: {
      leakedZero:
        "`{{expr}} && ...` inside JSX renders literal `0` when the value is zero. Use an explicit boolean comparison (`{{expr}} > 0 ? ... : null`) instead.",
    },
    schema: [],
  },
  create(context) {
    return {
      JSXExpressionContainer(node) {
        const expr = unwrapExpression(node.expression);
        if (expr?.type !== "LogicalExpression" || expr.operator !== "&&") return;
        // React renders a child. A prop such as `disabled={count && busy}` shows no `0`, unless the prop takes JSX.
        if (node.parent?.type === "JSXAttribute" && !unwrapExpression(expr.right)?.type.startsWith("JSX")) return;
        const left = guards(expr.left).find((guard) => isPotentiallyNumericOperand(guard));
        if (left === undefined) return;
        context.report({
          node: expr,
          messageId: "leakedZero",
          data: { expr: context.sourceCode.getText(left) },
        });
      },
    };
  },
};
