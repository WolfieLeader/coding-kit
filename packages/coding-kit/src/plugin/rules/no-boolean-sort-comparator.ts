import {
  getBlockStatements,
  getMemberPropertyName,
  isAstNode,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const SORT_METHODS = new Set(["sort", "toSorted"]);
const BOOLEAN_BINARY_OPS = new Set(["<", "<=", ">", ">=", "==", "===", "!=", "!=="]);

function isBooleanExpression(raw: AstNode | null | undefined): boolean {
  const node = unwrapExpression(raw);
  if (node === undefined) return false;
  if (node.type === "Literal" && typeof node.value === "boolean") return true;
  if (node.type === "BinaryExpression" && node.operator !== undefined && BOOLEAN_BINARY_OPS.has(node.operator)) {
    return true;
  }
  if (node.type === "UnaryExpression" && node.operator === "!") return true;
  return false;
}

function returnsBooleanComparator(fn: AstNode | undefined): boolean {
  const target = unwrapExpression(fn);
  if (target === undefined) return false;
  if (target.type !== "ArrowFunctionExpression" && target.type !== "FunctionExpression") return false;
  const body = target.body;
  if (!isAstNode(body)) return false;

  if (body.type !== "BlockStatement") {
    return isBooleanExpression(body);
  }

  const stmts = getBlockStatements(body);
  if (stmts.length === 1 && stmts[0]?.type === "ReturnStatement") {
    return isBooleanExpression(stmts[0].argument);
  }
  return false;
}

export const noBooleanSortComparator: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow boolean comparators in `.sort()` and `.toSorted()` (`(a, b) => a > b`), which return `true`/`false` instead of negative/zero/positive ordering numbers.",
    },
    messages: {
      booleanComparator:
        "Array `.{{method}}()` comparators must return a negative number, `0`, or a positive number — a boolean comparison (`a > b`) leaves elements silently unsorted. Use `a - b` for numbers or `a.localeCompare(b)` for strings.",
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
        const comparator = node.arguments?.[0];
        if (returnsBooleanComparator(comparator)) {
          context.report({ node: comparator ?? node, messageId: "booleanComparator", data: { method } });
        }
      },
    };
  },
};
