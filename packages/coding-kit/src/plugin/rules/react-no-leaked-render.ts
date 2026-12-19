import { getIdentifierName, getMemberPropertyName, unwrapExpression, type AstNode, type RuleModule } from "../ast.ts";

const NUMERIC_PROP_NAMES = new Set(["length", "size", "count", "total", "index", "offset", "limit"]);
const STANDALONE_NUMERIC_IDENT_RE = /^(?:count|total|num|length|size|index|idx|amount|balance|qty|quantity)$/i;
const CAMEL_NUMERIC_SUFFIX_RE = /(?:Count|Total|Length|Size|Index|Amount|Balance|Qty|Quantity)$/;

function isPotentiallyNumericOperand(raw: AstNode | null | undefined): boolean {
  const node = unwrapExpression(raw);
  if (node === undefined) return false;
  if (node.type === "Literal" && typeof node.value === "number") return true;
  if (node.type === "MemberExpression") {
    const prop = getMemberPropertyName(node);
    return prop !== undefined && NUMERIC_PROP_NAMES.has(prop);
  }
  if (node.type === "Identifier") {
    const name = getIdentifierName(node);
    return name !== undefined && (STANDALONE_NUMERIC_IDENT_RE.test(name) || CAMEL_NUMERIC_SUFFIX_RE.test(name));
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
        const left = unwrapExpression(expr.left);
        if (left === undefined || !isPotentiallyNumericOperand(left)) return;
        context.report({
          node: expr,
          messageId: "leakedZero",
          data: { expr: context.sourceCode.getText(left) },
        });
      },
    };
  },
};
