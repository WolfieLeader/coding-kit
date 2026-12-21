import {
  asNodeList,
  getMemberPropertyName,
  isAstNode,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const SORT_METHODS = new Set(["sort", "toSorted"]);
const BOOLEAN_COMPARE_OPS = new Set(["<", "<=", ">", ">=", "==", "===", "!=", "!=="]);

function isBooleanComparisonExpr(raw: AstNode | null | undefined): boolean {
  const node = unwrapExpression(raw);
  if (node === undefined) return false;
  return node.type === "BinaryExpression" && node.operator !== undefined && BOOLEAN_COMPARE_OPS.has(node.operator);
}

function getReturnedBooleanComparison(fn: AstNode): AstNode | undefined {
  const body = fn.body;
  if (!isAstNode(body)) return undefined;
  if (body.type !== "BlockStatement") {
    return isBooleanComparisonExpr(body) ? body : undefined;
  }
  const stmts = asNodeList(body.body);
  if (stmts.length !== 1) return undefined;
  const only = stmts[0];
  if (only?.type === "ReturnStatement" && isBooleanComparisonExpr(only.argument)) {
    return only.argument ?? only;
  }
  return undefined;
}

export const noBooleanSortComparator: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow boolean comparison expressions (`a > b`, `a < b`) as return values of `Array.prototype.sort()` / `toSorted()` comparators.",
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

        const badReturn = getReturnedBooleanComparison(comparator);
        if (badReturn !== undefined) {
          context.report({
            node: badReturn,
            messageId: "booleanComparator",
            data: { method },
          });
        }
      },
    };
  },
};
