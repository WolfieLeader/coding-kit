import {
  getIdentifierName,
  isGlobalOrBareIdentifier,
  isShadowedIdentifier,
  type RuleModule,
  unwrapExpression,
} from "../ast.ts";

export const noLeakedInterval: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require storing or returning the handle returned by setInterval() so intervals can be cleared cleanly.",
      recommended: true,
    },
    schema: [],
    messages: {
      leakedInterval:
        "Discarded setInterval() handle leaks a timer forever. Store the returned handle and clear it on shutdown/cleanup (or call .unref() if intentional).",
    },
  },
  create(context) {
    return {
      ExpressionStatement(node) {
        const expr = unwrapExpression(node.expression);
        if (expr?.type !== "CallExpression") return;
        const callee = unwrapExpression(expr.callee);
        if (!isGlobalOrBareIdentifier(callee, "setInterval")) return;

        if (getIdentifierName(callee) === "setInterval" && isShadowedIdentifier(context, expr, "setInterval")) {
          return;
        }

        context.report({
          node: expr,
          messageId: "leakedInterval",
        });
      },
    };
  },
};
