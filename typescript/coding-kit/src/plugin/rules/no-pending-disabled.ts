import { isAstNode, type AstNode, type RuleModule } from "../ast.ts";

const PENDING_WORDS =
  /\b(?:is|has)?(?:pending|busy|loading|sending|saving|verifying|checking|retrying|submitting|uploading|fetching|mutating|deleting|creating|removing|archiving|signing|refreshing|waiting)\b/i;

export const noPendingDisabled: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow binding JSX `disabled` to an in-flight/pending state; disabling a focused control ejects keyboard focus and breaks Escape/Tab handling.",
    },
    messages: {
      pendingDisabled:
        "Setting `disabled` while an action is pending ejects keyboard focus from the control and breaks Escape/Tab in dialogs. Use `aria-disabled` / `aria-busy` with a guarded click handler, or `readOnly` on inputs.",
    },
    schema: [],
  },
  create(context) {
    return {
      JSXAttribute(node: AstNode) {
        const attrName = isAstNode(node.name) ? node.name : undefined;
        const attrValue = isAstNode(node.value) ? node.value : undefined;
        if (attrName?.type !== "JSXIdentifier" || attrName.name !== "disabled") return;
        if (attrValue?.type !== "JSXExpressionContainer") return;
        const expr = attrValue.expression;
        if (expr === null || expr === undefined || expr.type === "JSXEmptyExpression") return;

        const text = context.sourceCode.getText(expr);
        if (PENDING_WORDS.test(text)) {
          context.report({ node, messageId: "pendingDisabled" });
        }
      },
    };
  },
};
