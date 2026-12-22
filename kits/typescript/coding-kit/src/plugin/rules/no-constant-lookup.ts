import { type AstNode, getMemberPropertyName, type RuleContext, type RuleModule, unwrapExpression } from "../ast.ts";

const REFERENCE_LOOKUP_METHODS = new Set(["includes", "indexOf", "lastIndexOf"]);

function isFreshCompositeLiteral(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  return target !== undefined && (target.type === "ObjectExpression" || target.type === "ArrayExpression");
}

function getNumericLiteralValue(node: AstNode | null | undefined): number | undefined {
  const target = unwrapExpression(node);
  if (target === undefined) return undefined;
  if (target.type === "Literal" && typeof target.value === "number") {
    return target.value;
  }
  if (target.type === "UnaryExpression" && target.operator === "-") {
    const inner = unwrapExpression(target.argument);
    if (inner?.type === "Literal" && typeof inner.value === "number") {
      return -inner.value;
    }
  }
  return undefined;
}

const NUMBER_CHECKS = ["isSafeInteger", "isInteger", "isFinite", "isNaN"];

/** `list.length` or `map.size`. A value the file also hands to `Number.isInteger()` is a plain number, which can be negative. */
function isLengthOrSizeAccess(node: AstNode | null | undefined, context: RuleContext): boolean {
  const target = unwrapExpression(node);
  if (target?.type !== "MemberExpression") return false;
  const prop = getMemberPropertyName(target);
  if (prop !== "length" && prop !== "size") return false;
  const file = context.sourceCode.text ?? context.sourceCode.getText();
  const text = context.sourceCode.getText(target);
  return !NUMBER_CHECKS.some((check) => file.includes(`Number.${check}(${text})`));
}

function isIndexOfCall(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target?.type !== "CallExpression") return false;
  const callee = unwrapExpression(target.callee);
  if (callee?.type !== "MemberExpression") return false;
  const method = getMemberPropertyName(callee);
  return method === "indexOf" || method === "lastIndexOf" || method === "findIndex" || method === "search";
}

function isAbsurdLengthCompare(op: string, num: number, reversed: boolean): boolean {
  if (num !== 0) return false;
  if (!reversed) return op === "<" || op === ">=";
  return op === ">" || op === "<=";
}

function isAbsurdIndexOfCompare(op: string, num: number, reversed: boolean): boolean {
  if (num !== -1) return false;
  if (!reversed) return op === "<" || op === ">=";
  return op === ">" || op === "<=";
}

export const noConstantLookup: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow lookups with freshly allocated object/array literals and absurd .length/.size/indexOf() boundary comparisons.",
      recommended: true,
    },
    schema: [],
    messages: {
      freshLiteralLookup:
        "`.{{method}}()` with a freshly allocated object or array literal uses reference identity and can never match an existing entry.",
      absurdLengthCompare:
        "Comparing `.length`/`.size` with `{{op}} 0` is always constant (length is never negative). Use `=== 0` or `> 0`.",
      absurdIndexOfCompare:
        "Comparing `indexOf()` with `{{op}} -1` is always constant (indexOf returns >= -1). Use `!== -1` or `>= 0`.",
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);
        if (method === undefined || !REFERENCE_LOOKUP_METHODS.has(method)) return;
        const firstArg = node.arguments?.[0];
        if (isFreshCompositeLiteral(firstArg)) {
          context.report({
            node: firstArg ?? node,
            messageId: "freshLiteralLookup",
            data: { method },
          });
        }
      },
      BinaryExpression(node) {
        const op = node.operator;
        if (op !== "<" && op !== "<=" && op !== ">" && op !== ">=") return;

        const rightNum = getNumericLiteralValue(node.right);
        if (rightNum !== undefined) {
          if (isAbsurdLengthCompare(op, rightNum, false) && isLengthOrSizeAccess(node.left, context)) {
            context.report({ node, messageId: "absurdLengthCompare", data: { op } });
            return;
          }
          if (isIndexOfCall(node.left) && isAbsurdIndexOfCompare(op, rightNum, false)) {
            context.report({ node, messageId: "absurdIndexOfCompare", data: { op } });
            return;
          }
        }

        const leftNum = getNumericLiteralValue(node.left);
        if (leftNum !== undefined) {
          if (isAbsurdLengthCompare(op, leftNum, true) && isLengthOrSizeAccess(node.right, context)) {
            context.report({ node, messageId: "absurdLengthCompare", data: { op } });
            return;
          }
          if (isIndexOfCall(node.right) && isAbsurdIndexOfCompare(op, leftNum, true)) {
            context.report({ node, messageId: "absurdIndexOfCompare", data: { op } });
          }
        }
      },
    };
  },
};
