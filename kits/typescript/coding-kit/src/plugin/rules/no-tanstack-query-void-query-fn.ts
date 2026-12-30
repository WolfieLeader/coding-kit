import {
  asNodeList,
  calledFunction,
  functionOf,
  FUNCTION_TYPES,
  getBlockStatements,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  isAstNode,
  isUndefinedNode,
  nameOf,
  resolveConstExpr,
  resolveStaticBoolean,
  someNode,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";
import { leaves } from "../origin.ts";

/** Every call that runs a `queryFn`, for a file that gets its client from elsewhere and imports no TanStack Query. */
const QUERY_CALLERS = new Set([
  "ensureInfiniteQueryData",
  "ensureQueryData",
  "fetchInfiniteQuery",
  "fetchQuery",
  "infiniteQueryOptions",
  "prefetchInfiniteQuery",
  "prefetchQuery",
  "queryOptions",
  "useInfiniteQuery",
  "useQuery",
  "useSuspenseInfiniteQuery",
  "useSuspenseQuery",
]);
const QUERY_PACKAGE = /^@tanstack\/[a-z-]*query[a-z-]*$/;
/** `fail()` of another file, which returns `never`. */
const FAILS = /^(?:assertNever|fail|panic|raise|throw|unreachable)/i;

/** Whether a call never comes back: `redirect()` of Next.js, or `fail(): never` of this file. */
function neverReturns(statement: AstNode, context: RuleContext): boolean {
  const call = unwrapExpression(statement.expression);
  if (call?.type !== "CallExpression") return false;
  const type = calledFunction(call, context)?.returnType?.typeAnnotation;
  return type?.type === "TSNeverKeyword" || FAILS.test(nameOf(call.callee) ?? "") || leaves(statement, context);
}

const hasBreak = (body: AstNode | undefined): boolean => someNode([body], ({ type }) => type === "BreakStatement");

/** Whether the code goes on after a statement. A `switch` whose last case leaves has them all, as TypeScript says. */
function goesOn(statement: AstNode | null | undefined, context: RuleContext): boolean {
  switch (statement?.type) {
    case "ReturnStatement":
    case "ThrowStatement":
      return false;
    case "BlockStatement":
      return getBlockStatements(statement).every((inner) => goesOn(inner, context));
    case "ExpressionStatement":
      return !neverReturns(statement, context);
    case "IfStatement": {
      const taken = isAstNode(statement.consequent) ? statement.consequent : undefined;
      return goesOn(taken, context) || goesOn(statement.alternate, context);
    }
    case "TryStatement": {
      if (isAstNode(statement.finalizer) && !goesOn(statement.finalizer, context)) return false;
      const caught = isAstNode(statement.handler?.body) ? statement.handler.body : undefined;
      return goesOn(statement.block, context) || (caught !== undefined && goesOn(caught, context));
    }
    case "SwitchStatement": {
      const last = statement.cases?.at(-1)?.consequent;
      return hasBreak(statement) || asNodeList(last).every((inner) => goesOn(inner, context));
    }
    case "DoWhileStatement":
    case "ForStatement":
    case "WhileStatement": {
      const isEndless = statement.test == null || resolveStaticBoolean(statement.test, context) === true;
      return !isEndless || hasBreak(isAstNode(statement.body) ? statement.body : undefined);
    }
    default:
      return true;
  }
}

/** Whether some way through the function gives `undefined`: `return;`, `return undefined`, or the end of its body. */
function canGiveNothing(fn: AstNode, context: RuleContext): boolean {
  const body = isAstNode(fn.body) ? fn.body : undefined;
  if (body?.type !== "BlockStatement") return isUndefinedNode(body);
  let givesNothing = goesOn(body, context);
  walkAst(body, (inner) => {
    if (inner.type === "ReturnStatement") givesNothing ||= inner.argument == null || isUndefinedNode(inner.argument);
    return !FUNCTION_TYPES.has(inner.type);
  });
  return givesNothing;
}

export const noTanstackQueryVoidQueryFn: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow TanStack Query `queryFn` callbacks that give `undefined` on some path (`return;`, or an end without a `return`), which TanStack Query rejects at runtime.",
    },
    messages: {
      voidQueryFn:
        "`queryFn` must return a defined value (or `null`) on every path; returning `undefined` causes TanStack Query to fail at runtime.",
    },
    schema: [],
  },
  create(context) {
    let usesQuery = false;
    const reported = new Set<AstNode>();
    const check = (option: AstNode | undefined): void => {
      const fn = isAstNode(option?.value) ? functionOf(option.value, context) : undefined;
      if (fn === undefined || reported.has(fn) || !canGiveNothing(fn, context)) return;
      reported.add(fn);
      context.report({ node: fn, messageId: "voidQueryFn" });
    };
    return {
      ImportDeclaration(node) {
        usesQuery ||= QUERY_PACKAGE.test(getStringValue(node.source) ?? "");
      },
      Property(node) {
        if (usesQuery && getPropertyName(node.key, node.computed) === "queryFn") check(node);
      },
      CallExpression(node) {
        if (!QUERY_CALLERS.has(nameOf(node.callee) ?? "")) return;
        check(getObjectProperty(resolveConstExpr(node.arguments?.[0], context), "queryFn"));
      },
    };
  },
};
