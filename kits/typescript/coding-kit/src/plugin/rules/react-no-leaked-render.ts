import {
  functionOf,
  getIdentifierName,
  getMemberPropertyName,
  isAstNode,
  returnedValues,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const NUMERIC_PROP_NAMES = new Set(["length", "size", "count", "total", "index", "offset"]);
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
    (node.operator === "-" || node.operator === "*" || node.operator === "/" || node.operator === "%")
  ) {
    return true;
  }
  // `first + last` can be two texts, and an empty one shows nothing.
  return (
    node.type === "BinaryExpression" &&
    node.operator === "+" &&
    [node.left, node.right].some((side) => {
      const operand = unwrapExpression(side);
      return operand !== undefined && isPotentiallyNumericOperand(operand);
    })
  );
}

const isJsx = (node: AstNode | null | undefined): boolean => unwrapExpression(node)?.type.startsWith("JSX") === true;

/** Each `a && b` whose value is on the page, also in a branch of `?:`, after `??` or `||`, and in `rows.map(…)`. */
function shown(raw: AstNode | null | undefined, context: RuleContext): readonly AstNode[] {
  const node = unwrapExpression(raw);
  if (node?.type === "ConditionalExpression") {
    return [node.consequent, node.alternate].filter(isAstNode).flatMap((branch) => shown(branch, context));
  }
  if (node?.type === "LogicalExpression") {
    if (node.operator === "&&") return [node, ...shown(node.right, context)];
    // `(count && <List />) || <Empty />` shows no `0`.
    return [...(node.operator === "??" ? shown(node.left, context) : []), ...shown(node.right, context)];
  }
  if (node?.type === "CallExpression" && getMemberPropertyName(unwrapExpression(node.callee)) === "map") {
    const each = functionOf(node.arguments?.[0], context);
    return each === undefined ? [] : returnedValues(each).flatMap((value) => shown(value, context));
  }
  return [];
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
        const direct = unwrapExpression(node.expression);
        // React renders a child. A prop such as `disabled={count && busy}` shows no `0`, unless the prop takes JSX.
        const isChild = node.parent?.type !== "JSXAttribute";
        for (const expr of shown(direct, context)) {
          if (!isJsx(expr.right) && !(isChild && expr === direct)) continue;
          const left = guards(expr.left).find((guard) => isPotentiallyNumericOperand(guard));
          if (left === undefined) continue;
          context.report({
            node: expr,
            messageId: "leakedZero",
            data: { expr: context.sourceCode.getText(left) },
          });
        }
      },
    };
  },
};
