import {
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  isAstNode,
  isUndefinedNode,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const SETTER_PATTERN = /^set[A-Z]/;

const ASYNC_OR_SUBSCRIPTION_NAMES = new Set([
  "addEventListener",
  "subscribe",
  "on",
  "observe",
  "connect",
  "fetch",
  "setTimeout",
  "setInterval",
  "requestAnimationFrame",
  "then",
  "AbortController",
  "WebSocket",
  "EventSource",
  "ResizeObserver",
  "IntersectionObserver",
  "MutationObserver",
]);

function isUseEffectCall(node: AstNode): boolean {
  const callee = unwrapExpression(node.callee);
  if (getIdentifierName(callee) === "useEffect") return true;
  if (
    callee?.type === "MemberExpression" &&
    getIdentifierName(unwrapExpression(callee.object)) === "React" &&
    getMemberPropertyName(callee) === "useEffect"
  ) {
    return true;
  }
  return false;
}

function hasCleanupOrExternalSideEffect(callback: AstNode): boolean {
  const body = callback.body;
  if (!isAstNode(body)) return false;

  const found = { value: false };

  // Check direct return statements (cleanup functions) without descending into nested functions.
  if (body.type === "BlockStatement") {
    walkAst(body, (current) => {
      if (found.value) return false;
      if (
        current !== body &&
        (current.type === "ArrowFunctionExpression" ||
          current.type === "FunctionExpression" ||
          current.type === "FunctionDeclaration")
      ) {
        return false;
      }
      if (current.type === "ReturnStatement" && current.argument !== null && current.argument !== undefined) {
        found.value = true;
        return false;
      }
      return undefined;
    });
  }

  if (found.value) return true;

  // Check for async work, subscriptions, timers, observers, or network calls anywhere in effect.
  walkAst(body, (current) => {
    if (found.value) return false;
    if (current.type === "AwaitExpression" || current.type === "ImportExpression") {
      found.value = true;
      return false;
    }
    if (current.type === "CallExpression" || current.type === "NewExpression") {
      const callee = unwrapExpression(current.callee);
      const name = callee?.type === "MemberExpression" ? getMemberPropertyName(callee) : getIdentifierName(callee);
      if (name !== undefined && ASYNC_OR_SUBSCRIPTION_NAMES.has(name)) {
        found.value = true;
        return false;
      }
    }
    return undefined;
  });

  return found.value;
}

function findUnconditionalSetterCall(callback: AstNode): { node: AstNode; name: string } | undefined {
  const body = callback.body;
  if (!isAstNode(body)) return undefined;

  const checkExpression = (exprNode: AstNode | null | undefined): { node: AstNode; name: string } | undefined => {
    const expr = unwrapExpression(exprNode);
    if (expr?.type !== "CallExpression") return undefined;
    const name = getIdentifierName(unwrapExpression(expr.callee));
    if (name !== undefined && SETTER_PATTERN.test(name)) {
      return { node: expr, name };
    }
    return undefined;
  };

  if (body.type !== "BlockStatement") {
    return checkExpression(body);
  }

  for (const stmt of getBlockStatements(body)) {
    if (stmt.type !== "ExpressionStatement") continue;
    const hit = checkExpression(stmt.expression);
    if (hit !== undefined) return hit;
  }

  return undefined;
}

export const reactEffectDiscipline: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require dependency arrays on useEffect and disallow unconditional synchronous setState syncing in effects.",
    },
    messages: {
      missingDeps:
        "useEffect is missing a dependency array and will re-run on every render; pass an explicit dependency array (e.g., [] or [dep]).",
      syncSetState:
        "Avoid synchronously calling '{{setter}}' unconditionally inside useEffect; compute derived state during render or update state in the event handler instead.",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        if (!isUseEffectCall(node)) return;
        const args = node.arguments ?? [];
        if (args.length === 0) return;

        if (args.length < 2 || isUndefinedNode(args[1])) {
          context.report({ node, messageId: "missingDeps" });
          return;
        }

        const callback = unwrapExpression(args[0]);
        if (
          callback === undefined ||
          (callback.type !== "ArrowFunctionExpression" && callback.type !== "FunctionExpression") ||
          callback.async === true
        ) {
          return;
        }

        if (hasCleanupOrExternalSideEffect(callback)) return;

        const setterCall = findUnconditionalSetterCall(callback);
        if (setterCall !== undefined) {
          context.report({
            node: setterCall.node,
            messageId: "syncSetState",
            data: { setter: setterCall.name },
          });
        }
      },
    };
  },
};
