import {
  getIdentifierName,
  getMemberPropertyName,
  isConstantLiteral,
  unwrapExpression,
  type AstNode,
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

function walkFluentChainMethods(callNode: AstNode): string[] {
  const methods: string[] = [];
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
      if (method !== undefined) methods.push(method);
      current = parent.parent;
      continue;
    }
    break;
  }

  return methods;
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
        "Drizzle update().set() chain has no .where(...) clause and will overwrite every row in the table; add .where(...) to scope the update.",
      deleteMissingWhere:
        "Drizzle delete() chain has no .where(...) clause and will delete every row in the table; add .where(...) to scope the delete.",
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
          const prevCall = unwrapExpression(callee.object);
          if (prevCall?.type !== "CallExpression") return;
          const prevCallee = unwrapExpression(prevCall.callee);
          if (prevCallee?.type !== "MemberExpression" || getMemberPropertyName(prevCallee) !== "update") {
            return;
          }
          const updateArgs = prevCall.arguments ?? [];
          if (updateArgs.length !== 1 || isConstantLiteral(updateArgs[0])) return;

          const chained = walkFluentChainMethods(node);
          if (!chained.includes("where")) {
            context.report({ node, messageId: "updateMissingWhere" });
          }
          return;
        }

        if (method === "delete") {
          const deleteArgs = node.arguments ?? [];
          if (deleteArgs.length !== 1 || isConstantLiteral(deleteArgs[0])) return;

          const chained = walkFluentChainMethods(node);
          if (chained.includes("where")) return;

          const receiverName = extractReceiverName(callee.object);
          const isDbReceiver = receiverName !== undefined && DRIZZLE_RECEIVER_PATTERN.test(receiverName);
          const hasDrizzleHint = chained.some((m) => DRIZZLE_CHAIN_HINTS.has(m));

          if (isDbReceiver || hasDrizzleHint) {
            context.report({ node, messageId: "deleteMissingWhere" });
          }
        }
      },
    };
  },
};
