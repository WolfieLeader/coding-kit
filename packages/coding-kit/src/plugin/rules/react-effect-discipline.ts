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
const EFFECT_HOOKS = new Set(["useEffect", "useLayoutEffect"]);

const RESOURCE_STARTERS = new Set([
  "addEventListener",
  "setInterval",
  "setTimeout",
  "requestAnimationFrame",
  "requestIdleCallback",
  "observe",
  "subscribe",
  "getUserMedia",
  "watchPosition",
]);

const RESOURCE_CONSTRUCTORS = new Set([
  "AbortController",
  "IntersectionObserver",
  "ResizeObserver",
  "MutationObserver",
  "WebSocket",
  "EventSource",
  "BroadcastChannel",
  "Worker",
]);

const CLIENT_FETCH_VERBS = new Set(["$get", "$post", "$put", "$patch", "$delete"]);

const ASYNC_OR_SUBSCRIPTION_NAMES = new Set([
  ...RESOURCE_STARTERS,
  ...RESOURCE_CONSTRUCTORS,
  "on",
  "connect",
  "fetch",
  "then",
]);

function isEffectHookCall(node: AstNode): boolean {
  const callee = unwrapExpression(node.callee);
  const direct = getIdentifierName(callee);
  if (direct !== undefined && EFFECT_HOOKS.has(direct)) return true;
  if (callee?.type === "MemberExpression" && getIdentifierName(unwrapExpression(callee.object)) === "React") {
    const member = getMemberPropertyName(callee);
    return member !== undefined && EFFECT_HOOKS.has(member);
  }
  return false;
}

function returnsCleanupValue(arg: AstNode | null | undefined): boolean {
  if (arg === null || arg === undefined) return false;
  if (isUndefinedNode(arg)) return false;
  const target = unwrapExpression(arg);
  if (target === undefined) return false;
  if (target.type === "Literal") return false;
  if (target.type === "UnaryExpression" && target.operator === "void") return false;
  return true;
}

function hasDirectCleanupReturn(callback: AstNode): boolean {
  const body = callback.body;
  if (!isAstNode(body)) return false;

  if (body.type !== "BlockStatement") {
    const target = unwrapExpression(body);
    if (target?.type === "CallExpression") {
      const name = getIdentifierName(unwrapExpression(target.callee));
      if (name !== undefined && SETTER_PATTERN.test(name)) {
        return false;
      }
    }
    return returnsCleanupValue(body);
  }

  let found = false;
  walkAst(body, (current) => {
    if (found) return false;
    if (
      current !== body &&
      (current.type === "ArrowFunctionExpression" ||
        current.type === "FunctionExpression" ||
        current.type === "FunctionDeclaration")
    ) {
      return false;
    }
    if (current.type === "ReturnStatement" && returnsCleanupValue(current.argument)) {
      found = true;
      return false;
    }
    return undefined;
  });
  return found;
}

function findFetchOrResourceStart(callback: AstNode): {
  readonly fetchNode: AstNode | undefined;
  readonly started: { readonly node: AstNode; readonly name: string } | undefined;
  readonly hasAnyExternalSideEffect: boolean;
} {
  const body = callback.body;
  if (!isAstNode(body)) return { fetchNode: undefined, started: undefined, hasAnyExternalSideEffect: false };

  let fetchNode: AstNode | undefined;
  let started: { readonly node: AstNode; readonly name: string } | undefined;
  let hasAnyExternalSideEffect = false;

  walkAst(body, (current) => {
    if (current.type === "AwaitExpression" || current.type === "ImportExpression") {
      hasAnyExternalSideEffect = true;
      return undefined;
    }
    if (current.type === "CallExpression") {
      const callee = unwrapExpression(current.callee);
      const name = callee?.type === "MemberExpression" ? getMemberPropertyName(callee) : getIdentifierName(callee);
      if (name !== undefined) {
        if (ASYNC_OR_SUBSCRIPTION_NAMES.has(name)) {
          hasAnyExternalSideEffect = true;
        }
        if (fetchNode === undefined && (name === "fetch" || CLIENT_FETCH_VERBS.has(name))) {
          fetchNode = current;
        }
        if (started === undefined && RESOURCE_STARTERS.has(name)) {
          started = { node: current, name };
        }
      }
      return undefined;
    }
    if (current.type === "NewExpression") {
      const callee = unwrapExpression(current.callee);
      const name = callee?.type === "MemberExpression" ? getMemberPropertyName(callee) : getIdentifierName(callee);
      if (name !== undefined && RESOURCE_CONSTRUCTORS.has(name)) {
        hasAnyExternalSideEffect = true;
        if (started === undefined) {
          started = { node: current, name };
        }
      }
    }
    return undefined;
  });

  return { fetchNode, started, hasAnyExternalSideEffect };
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

function isRefSyncOnlyEffect(callback: AstNode | undefined): boolean {
  if (callback === undefined) return false;
  const body = callback.body;
  if (!isAstNode(body)) return false;

  const isRefCurrentAssign = (exprNode: AstNode | null | undefined): boolean => {
    const expr = unwrapExpression(exprNode);
    if (expr?.type !== "AssignmentExpression" || expr.operator !== "=") return false;
    const left = unwrapExpression(expr.left);
    return left?.type === "MemberExpression" && getMemberPropertyName(left) === "current";
  };

  if (body.type !== "BlockStatement") {
    return isRefCurrentAssign(body);
  }
  const stmts = getBlockStatements(body);
  if (stmts.length === 0) return false;
  return stmts.every((stmt) => stmt.type === "ExpressionStatement" && isRefCurrentAssign(stmt.expression));
}

export const reactEffectDiscipline: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require dependency arrays on useEffect/useLayoutEffect, require cleanup for timers/listeners/observers, disallow fetching in effects, and disallow unconditional sync setState.",
    },
    messages: {
      missingDeps:
        "useEffect is missing a dependency array and will re-run on every render; pass an explicit dependency array (e.g., [] or [dep]).",
      syncSetState:
        "Avoid synchronously calling '{{setter}}' unconditionally inside useEffect; compute derived state during render or update state in the event handler instead.",
      fetchInEffect:
        "Do not fetch data inside useEffect; load data in a route loader or TanStack Query so caching, cancellation, and error states are handled consistently.",
      missingCleanup:
        "This effect starts `{{name}}` without returning a cleanup function; return a cleanup that stops/removes it on unmount.",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        if (!isEffectHookCall(node)) return;
        const args = node.arguments ?? [];
        if (args.length === 0) return;

        const callback = unwrapExpression(args[0]);
        if (args.length < 2 || isUndefinedNode(args[1])) {
          // Updating `.current` on a ref after every commit intentionally omits the dependency array.
          if (isRefSyncOnlyEffect(callback)) return;
          context.report({ node, messageId: "missingDeps" });
          return;
        }

        if (
          callback === undefined ||
          (callback.type !== "ArrowFunctionExpression" && callback.type !== "FunctionExpression")
        ) {
          return;
        }

        const hasCleanup = hasDirectCleanupReturn(callback);
        const { fetchNode, started, hasAnyExternalSideEffect } = findFetchOrResourceStart(callback);

        if (fetchNode !== undefined) {
          context.report({ node: fetchNode, messageId: "fetchInEffect" });
          return;
        }

        if (started !== undefined && !hasCleanup) {
          context.report({ node: started.node, messageId: "missingCleanup", data: { name: started.name } });
          return;
        }

        if (callback.async === true || hasCleanup || hasAnyExternalSideEffect) return;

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
