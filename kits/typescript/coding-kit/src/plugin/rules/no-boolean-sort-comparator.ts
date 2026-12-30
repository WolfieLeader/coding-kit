import {
  getMemberPropertyName,
  isTypeChecked,
  onlyReturnedValue,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const SORT_METHODS = new Set(["sort", "toSorted"]);
const BOOLEAN_COMPARE_OPS = new Set(["<", "<=", ">", ">=", "==", "===", "!=", "!=="]);

function isBooleanComparison(node: AstNode | undefined): boolean {
  return node?.type === "BinaryExpression" && BOOLEAN_COMPARE_OPS.has(node.operator ?? "");
}

export const noBooleanSortComparator: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow boolean comparison expressions (`a > b`, `a < b`) as return values of `Array.prototype.sort()` / `toSorted()` comparators, in the files that `tsc` doesn't read.",
    },
    messages: {
      booleanComparator:
        "`{{method}}()` comparators must return a negative, zero, or positive number — returning a boolean (`true`/`false` -> `1`/`0`) breaks sorting order in V8/JavaScriptCore. Return `a - b` or `a.localeCompare(b)`.",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        // TS2345: a boolean is no number.
        if (isTypeChecked(context.filename)) return;
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);
        if (method === undefined || !SORT_METHODS.has(method)) return;

        const comparator = unwrapExpression(node.arguments?.[0]);
        if (
          comparator === undefined ||
          (comparator.type !== "ArrowFunctionExpression" && comparator.type !== "FunctionExpression")
        ) {
          return;
        }
        if ((comparator.params?.length ?? 0) !== 2) return;

        const returned = onlyReturnedValue(comparator);
        if (returned !== undefined && isBooleanComparison(returned)) {
          context.report({
            node: returned,
            messageId: "booleanComparator",
            data: { method },
          });
        }
      },
    };
  },
};
