import { type AstNode, getMemberPropertyName, getStringValue, type RuleModule, unwrapExpression } from "../ast.ts";

const EQUALITY_OPS = new Set(["===", "!==", "==", "!="]);
const STRING_MATCH_METHODS = new Set(["includes", "startsWith", "endsWith"]);

type CaseDirection = "lower" | "upper";

function getCaseConversionDirection(node: AstNode | null | undefined): CaseDirection | undefined {
  const target = unwrapExpression(node);
  if (target?.type !== "CallExpression") return undefined;
  const callee = unwrapExpression(target.callee);
  if (callee?.type !== "MemberExpression") return undefined;
  const method = getMemberPropertyName(callee);
  const argCount = target.arguments?.length ?? 0;

  if (method === "toLowerCase" && argCount === 0) return "lower";
  if (method === "toUpperCase" && argCount === 0) return "upper";
  // Locale-specific conversions (e.g. Turkish "tr") can intentionally produce non-ASCII case pairs.
  if (method === "toLocaleLowerCase" && argCount === 0) return "lower";
  if (method === "toLocaleUpperCase" && argCount === 0) return "upper";
  return undefined;
}

function hasMismatchedCase(literal: string, direction: CaseDirection): boolean {
  if (direction === "lower") {
    return literal !== literal.toLowerCase();
  }
  return literal !== literal.toUpperCase();
}

export const noCaseMismatchedCompare: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow comparing a lowercased string against an uppercase literal (or vice versa), which can never match.",
      recommended: true,
    },
    schema: [],
    messages: {
      mismatchedCase:
        "Comparison against {{direction}}cased string uses literal with opposite case; this condition can never match.",
    },
  },
  create(context) {
    return {
      BinaryExpression(node) {
        if (node.operator === undefined || !EQUALITY_OPS.has(node.operator)) return;

        const leftDir = getCaseConversionDirection(node.left);
        const rightStr = getStringValue(node.right);
        if (leftDir !== undefined && rightStr !== undefined && hasMismatchedCase(rightStr, leftDir)) {
          context.report({
            node,
            messageId: "mismatchedCase",
            data: { direction: leftDir },
          });
          return;
        }

        const rightDir = getCaseConversionDirection(node.right);
        const leftStr = getStringValue(node.left);
        if (rightDir !== undefined && leftStr !== undefined && hasMismatchedCase(leftStr, rightDir)) {
          context.report({
            node,
            messageId: "mismatchedCase",
            data: { direction: rightDir },
          });
        }
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);
        if (method === undefined || !STRING_MATCH_METHODS.has(method)) return;

        const receiverDir = getCaseConversionDirection(callee.object);
        const argStr = getStringValue(node.arguments?.[0]);
        if (receiverDir !== undefined && argStr !== undefined && hasMismatchedCase(argStr, receiverDir)) {
          context.report({
            node,
            messageId: "mismatchedCase",
            data: { direction: receiverDir },
          });
        }
      },
    };
  },
};
