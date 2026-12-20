import {
  type AstNode,
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  type RuleModule,
  unwrapExpression,
} from "../ast.ts";

const LISTENER_METHODS = new Set(["on", "once", "addListener"]);

export const shutdownHandlesSigterm: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require Node.js and Bun services that handle SIGINT to also handle SIGTERM so container orchestrators can drain cleanly.",
      recommended: true,
    },
    schema: [],
    messages: {
      missingSigterm:
        "This file handles `SIGINT` without registering a `SIGTERM` handler. Containers and Kubernetes send `SIGTERM` for graceful shutdown.",
    },
  },
  create(context) {
    const sigintCalls: AstNode[] = [];
    let hasSigterm = false;

    return {
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        if (getIdentifierName(unwrapExpression(callee.object)) !== "process") return;
        const method = getMemberPropertyName(callee);
        if (method === undefined || !LISTENER_METHODS.has(method)) return;

        const signal = getStringValue(node.arguments?.[0]);
        if (signal === "SIGTERM") {
          hasSigterm = true;
        } else if (signal === "SIGINT") {
          sigintCalls.push(node);
        }
      },
      "Program:exit"() {
        if (hasSigterm || sigintCalls.length === 0) return;
        for (const call of sigintCalls) {
          context.report({ node: call, messageId: "missingSigterm" });
        }
      },
    };
  },
};
