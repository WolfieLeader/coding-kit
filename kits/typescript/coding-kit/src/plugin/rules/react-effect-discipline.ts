import {
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getStringValue,
  isAstNode,
  isUndefinedNode,
  resolveConstExpr,
  resolveStaticBoolean,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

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

  if (body.type !== "BlockStatement") return returnsCleanupValue(body);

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

/** A listener that removes itself: `{ once: true }`, or `{ signal }`, whose owner aborts it. */
function removesItself(call: AstNode, context: RuleContext): boolean {
  const options = resolveConstExpr(call.arguments?.[2], context);
  if (options?.type !== "ObjectExpression") return false;
  const once = getObjectProperty(options, "once")?.value;
  return (
    getObjectProperty(options, "signal") !== undefined ||
    (isAstNode(once) && resolveStaticBoolean(once, context) === true)
  );
}

/** `fetch(url)` or a Hono client's `$get`, which load data. A POST from an effect sends some, such as a page view. */
function loadsData(call: AstNode, name: string, context: RuleContext): boolean {
  if (name === "$get") return true;
  if (name !== "fetch") return false;
  const init = resolveConstExpr(call.arguments?.[1], context);
  const method = init?.type === "ObjectExpression" ? getObjectProperty(init, "method")?.value : undefined;
  const verb = isAstNode(method) ? getStringValue(method) : undefined;
  return verb === undefined || verb.toUpperCase() === "GET";
}

function findFetchOrResourceStart(
  callback: AstNode,
  context: RuleContext,
): {
  readonly fetchNode: AstNode | undefined;
  readonly started: { readonly node: AstNode; readonly name: string } | undefined;
} {
  let fetchNode: AstNode | undefined;
  let started: { readonly node: AstNode; readonly name: string } | undefined;
  const listeners = new Set<AstNode>();

  walkAst(isAstNode(callback.body) ? callback.body : undefined, (current) => {
    // A listener runs on its event, not when the effect does.
    if (listeners.has(current)) return false;
    if (current.type !== "CallExpression" && current.type !== "NewExpression") return undefined;
    const callee = unwrapExpression(current.callee);
    const name = callee?.type === "MemberExpression" ? getMemberPropertyName(callee) : getIdentifierName(callee);
    if (name === undefined) return undefined;

    if (current.type === "NewExpression") {
      if (RESOURCE_CONSTRUCTORS.has(name)) started ??= { node: current, name };
      return undefined;
    }
    if (loadsData(current, name, context)) fetchNode ??= current;
    if (name === "addEventListener") {
      const listener = unwrapExpression(current.arguments?.[1]);
      if (listener !== undefined) listeners.add(listener);
      if (removesItself(current, context)) return undefined;
    }
    if (RESOURCE_STARTERS.has(name)) started ??= { node: current, name };
    return undefined;
  });

  return { fetchNode, started };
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
        "Require dependency arrays on useEffect/useLayoutEffect, require cleanup for timers/listeners/observers, and disallow loading data in effects.",
    },
    messages: {
      missingDeps:
        "useEffect is missing a dependency array and will re-run on every render; pass an explicit dependency array (e.g., [] or [dep]).",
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

        const { fetchNode, started } = findFetchOrResourceStart(callback, context);

        if (fetchNode !== undefined) {
          context.report({ node: fetchNode, messageId: "fetchInEffect" });
          return;
        }

        if (started !== undefined && !hasDirectCleanupReturn(callback)) {
          context.report({ node: started.node, messageId: "missingCleanup", data: { name: started.name } });
        }
      },
    };
  },
};
