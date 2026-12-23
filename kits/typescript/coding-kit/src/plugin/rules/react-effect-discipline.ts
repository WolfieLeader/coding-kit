import {
  enclosingFunction,
  FUNCTION_TYPES,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getStringValue,
  isAstNode,
  isUndefinedNode,
  nameOf,
  resolveConstExpr,
  resolveStaticBoolean,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
  findVariable,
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

const STOPS_ONCE = new Set(["clearTimeout", "cancelAnimationFrame", "cancelIdleCallback"]);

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

/** Starters that run their callback once. */
const RUN_ONCE = new Set(["setTimeout", "requestAnimationFrame", "requestIdleCallback"]);
const MOVES_VIEW = new Set(["blur", "focus", "scroll", "scrollBy", "scrollIntoView", "scrollTo"]);

/** `() => list.current?.scrollTo(...)`: once the element is gone, a late run finds none and does nothing. */
function onlyMovesView(callback: AstNode | undefined): boolean {
  if (callback === undefined || !FUNCTION_TYPES.has(callback.type) || !isAstNode(callback.body)) return false;
  const { body } = callback;
  const steps = body.type === "BlockStatement" ? getBlockStatements(body).map((step) => step.expression) : [body];
  return (
    steps.length > 0 &&
    steps.every((step) => {
      const call = isAstNode(step) ? unwrapExpression(step) : undefined;
      const callee = call?.type === "CallExpression" ? unwrapExpression(call.callee) : undefined;
      return callee?.optional === true && MOVES_VIEW.has(getMemberPropertyName(callee) ?? "");
    })
  );
}

/** `timer.current = setTimeout(...)`, where the cleanup of another effect stops `timer.current`. */
function isStoppedByAnotherEffect(call: AstNode, effect: AstNode, context: RuleContext): boolean {
  const kept = call.parent?.type === "AssignmentExpression" ? unwrapExpression(call.parent.left) : undefined;
  if (kept?.type !== "MemberExpression" || getMemberPropertyName(kept) !== "current") return false;
  const name = context.sourceCode.getText(kept);
  let stops = false;
  walkAst(enclosingFunction(effect), (node) => {
    const parent = node.parent;
    // `return () => clearTimeout(timer.current)`, right in the effect's own function.
    const isCleanup =
      FUNCTION_TYPES.has(node.type) &&
      (parent?.type === "ReturnStatement" || (parent?.type === "ArrowFunctionExpression" && parent.body === node));
    const owner = isCleanup ? enclosingFunction(node)?.parent : undefined;
    if (owner?.type !== "CallExpression" || !isEffectHookCall(owner)) return;
    walkAst(node, (step) => {
      const isStop = step.type === "CallExpression" && STOPS_ONCE.has(nameOf(step.callee) ?? "");
      const stopped = isStop ? unwrapExpression(step.arguments?.[0]) : undefined;
      if (stopped !== undefined && context.sourceCode.getText(stopped) === name) stops = true;
    });
  });
  return stops;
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
  const needsCleanup = (call: AstNode): boolean =>
    !onlyMovesView(unwrapExpression(call.arguments?.[0])) && !isStoppedByAnotherEffect(call, callback, context);

  walkAst(isAstNode(callback.body) ? callback.body : undefined, (current) => {
    // A listener runs on its event, not when the effect does.
    if (listeners.has(current)) return false;
    if (current.type !== "CallExpression" && current.type !== "NewExpression") return undefined;
    const callee = unwrapExpression(current.callee);
    const name = callee?.type === "MemberExpression" ? getMemberPropertyName(callee) : getIdentifierName(callee);
    // `const { interval, setInterval } = useFilters()`: the setter of a state, and no timer. A package's `fetch` is one.
    const defined = callee?.type === "Identifier" ? findVariable(callee, context)?.defs?.[0]?.node : undefined;
    if (name === undefined || (defined !== undefined && !defined.type.startsWith("Import"))) return undefined;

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
    if (RUN_ONCE.has(name) && !needsCleanup(current)) return undefined;
    if (RESOURCE_STARTERS.has(name)) started ??= { node: current, name };
    return undefined;
  });

  return { fetchNode, started };
}

/**
 * True when an effect with no dependency array starts something or sets state on every render. One that only measures,
 * or keeps the newest callback in a ref, leaves the array out on purpose.
 */
function costsEveryRender(callback: AstNode, context: RuleContext): boolean {
  const { fetchNode, started } = findFetchOrResourceStart(callback, context);
  if (fetchNode !== undefined || (started !== undefined && RESOURCE_CONSTRUCTORS.has(started.name))) return true;
  return getBlockStatements(isAstNode(callback.body) ? callback.body : undefined).some((statement) => {
    const call = statement.type === "ExpressionStatement" ? unwrapExpression(statement.expression) : undefined;
    return call?.type === "CallExpression" && /^set[A-Z]/.test(getIdentifierName(unwrapExpression(call.callee)) ?? "");
  });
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
        "This effect has no dependency array, so it runs after every render, and what it starts or sets runs again each time. Pass one, such as `[]` or `[dep]`.",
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
          if (callback !== undefined && costsEveryRender(callback, context)) {
            context.report({ node, messageId: "missingDeps" });
          }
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
