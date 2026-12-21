import {
  getIdentifierName,
  getMemberPropertyName,
  isAstNode,
  isConstantLiteral,
  isUndefinedNode,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const DRIZZLE_RECEIVER_PATTERN = /^(?:db|tx|trx|conn|database|drizzle)$|(?:Db|Tx|Trx|Database|Drizzle)$/;

const DRIZZLE_CHAIN_HINTS = new Set(["returning", "execute", "prepare", "$dynamic"]);

function extractReceiverName(node: AstNode | null | undefined): string | undefined {
  const target = unwrapExpression(node);
  if (target === undefined) return undefined;
  if (target.type === "Identifier") return getIdentifierName(target);
  if (target.type === "MemberExpression") return getMemberPropertyName(target);
  if (target.type === "CallExpression") {
    const callee = unwrapExpression(target.callee);
    if (callee?.type === "MemberExpression") return getMemberPropertyName(callee);
    return getIdentifierName(callee);
  }
  return undefined;
}

interface ChainStep {
  readonly method: string;
  readonly call: AstNode;
}

function walkFluentChainSteps(callNode: AstNode): ChainStep[] {
  const steps: ChainStep[] = [];
  let current: AstNode = callNode;

  for (;;) {
    let parent = current.parent;
    if (parent?.type === "ChainExpression") {
      parent = parent.parent;
    }
    if (
      parent?.type === "MemberExpression" &&
      parent.object === current &&
      parent.parent?.type === "CallExpression" &&
      parent.parent.callee === parent
    ) {
      const method = getMemberPropertyName(parent);
      if (method !== undefined) steps.push({ method, call: parent.parent });
      current = parent.parent;
      continue;
    }
    break;
  }

  return steps;
}

const CONDITION_JOINERS = new Set(["and", "or"]);

/** Drizzle drops an undefined condition, and `and()`/`or()` of only undefined ones, and then writes every row. */
function canVanish(context: RuleContext, arg: AstNode | null | undefined): boolean {
  const node = resolveConstExpr(arg, context);
  if (node === undefined || isUndefinedNode(node)) return true;
  if (node.type === "Literal") return node.value === null;
  if (node.type === "ConditionalExpression") {
    return (
      canVanish(context, isAstNode(node.consequent) ? node.consequent : undefined) || canVanish(context, node.alternate)
    );
  }
  if (node.type === "LogicalExpression" && node.operator === "&&") return true;
  if (node.type === "CallExpression" && CONDITION_JOINERS.has(getIdentifierName(unwrapExpression(node.callee)) ?? "")) {
    return (node.arguments ?? []).every((condition) => canVanish(context, condition));
  }
  return false;
}

function hasValidWhere(context: RuleContext, steps: readonly ChainStep[]): boolean {
  return steps.some((step) => {
    if (step.method !== "where") return false;
    const args = step.call.arguments ?? [];
    if (args.length === 0) return false;
    return !canVanish(context, args[0]);
  });
}

export const drizzleWriteNeedsWhere: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require a .where(...) clause on Drizzle update().set() and delete() chains to prevent accidental full-table writes.",
    },
    messages: {
      updateMissingWhere:
        "Drizzle update().set() chain has no .where(...) clause, or one whose conditions can all be undefined, and will overwrite every row in the table; add a condition that is always set.",
      deleteMissingWhere:
        "Drizzle delete() chain has no .where(...) clause, or one whose conditions can all be undefined, and will delete every row in the table; add a condition that is always set.",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);

        if (method === "set") {
          const prevCall = resolveConstExpr(callee.object, context);
          if (prevCall?.type !== "CallExpression") return;
          const prevCallee = unwrapExpression(prevCall.callee);
          if (prevCallee?.type !== "MemberExpression" || getMemberPropertyName(prevCallee) !== "update") {
            return;
          }
          const updateArgs = prevCall.arguments ?? [];
          if (updateArgs.length !== 1 || isConstantLiteral(updateArgs[0])) return;

          const steps = walkFluentChainSteps(node);
          if (!hasValidWhere(context, steps)) {
            context.report({ node, messageId: "updateMissingWhere" });
          }
          return;
        }

        if (method === "delete") {
          const deleteArgs = node.arguments ?? [];
          if (deleteArgs.length !== 1 || isConstantLiteral(deleteArgs[0])) return;

          const steps = walkFluentChainSteps(node);
          if (hasValidWhere(context, steps)) return;

          const receiverName = extractReceiverName(callee.object);
          const isDbReceiver = receiverName !== undefined && DRIZZLE_RECEIVER_PATTERN.test(receiverName);
          const hasDrizzleHint = steps.some((step) => DRIZZLE_CHAIN_HINTS.has(step.method));

          if (isDbReceiver || hasDrizzleHint) {
            context.report({ node, messageId: "deleteMissingWhere" });
          }
        }
      },
    };
  },
};
