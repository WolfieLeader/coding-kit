import {
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const MIN_REASON_LENGTH = 10;

function hasAdequateReason(node: AstNode | undefined): boolean {
  const text = getStringValue(node);
  return text !== undefined && text.trim().length >= MIN_REASON_LENGTH;
}

export const slowTestReason: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require an explicit reason (>=10 chars) on `test.slow()` and disallow `test.setTimeout()`, which raises the test budget without documenting the cause.",
    },
    messages: {
      missingReason:
        "`test.slow()` without a concrete cause hides why the test needs extra time. Pass a reason (>=10 chars) such as `test.slow(true, 'runs full multi-step signup flow')`, or fix the slowness.",
      setTimeoutDisallowed:
        "`test.setTimeout()` raises a test's time budget without recording a reason. Use `test.slow(true, '<concrete cause>')` instead, or fix the underlying slowness.",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        if (getIdentifierName(unwrapExpression(callee.object)) !== "test") return;

        const method = getMemberPropertyName(callee);
        if (method === "slow") {
          const reasonArg = node.arguments?.[1];
          if (!hasAdequateReason(reasonArg)) {
            context.report({ node, messageId: "missingReason" });
          }
          return;
        }

        if (method === "setTimeout") {
          context.report({ node, messageId: "setTimeoutDisallowed" });
        }
      },
    };
  },
};
