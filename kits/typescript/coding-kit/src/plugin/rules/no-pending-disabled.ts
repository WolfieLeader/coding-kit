import {
  getIdentifierName,
  getMemberPropertyName,
  isAstNode,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const ACTIVITY =
  "loading|sending|saving|verifying|checking|retrying|submitting|uploading|fetching|mutating|deleting|creating|removing|archiving|signing|refreshing";
// `saving`, `isPending`, `uploadPending`; and `isFetchingNextPage`, but not `isPendingApproval`, a state of the record.
const PENDING_NAME = new RegExp(`^(?:.*[a-z\\d])??(?:pending|busy|waiting|${ACTIVITY})$|^is(?:${ACTIVITY})[A-Z]`, "i");
const SET_READS = new Set(["has", "includes", "get"]);

function isPendingName(name: string | undefined): boolean {
  return name !== undefined && PENDING_NAME.test(name);
}

/** Whether the value is truthy while an action runs. `negated` is true under a `!`, where a pending name means "idle". */
function readsPending(expression: AstNode | null | undefined, negated = false): boolean {
  const node = unwrapExpression(expression);
  switch (node?.type) {
    case "UnaryExpression":
      return node.operator === "!" && readsPending(node.argument, !negated);
    case "LogicalExpression":
    case "BinaryExpression":
      return readsPending(node.left, negated) || readsPending(node.right, negated);
    case "ConditionalExpression":
      return [node.test, node.consequent, node.alternate].some(
        (part) => isAstNode(part) && readsPending(part, negated),
      );
    case "CallExpression": {
      const callee = unwrapExpression(node.callee);
      const readsSet = callee?.type === "MemberExpression" && SET_READS.has(getMemberPropertyName(callee) ?? "");
      return readsPending(readsSet ? callee.object : callee, negated);
    }
    case "MemberExpression":
      return node.computed === true
        ? readsPending(node.object, negated)
        : !negated && isPendingName(getMemberPropertyName(node));
    case "Identifier":
      return !negated && isPendingName(getIdentifierName(node));
    default:
      return false;
  }
}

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
        if (readsPending(attrValue.expression)) {
          context.report({ node, messageId: "pendingDisabled" });
        }
      },
    };
  },
};
