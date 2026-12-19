import {
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  isAstNode,
  isUndefinedNode,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const QUERY_CALLERS = new Set([
  "useQuery",
  "useSuspenseQuery",
  "useInfiniteQuery",
  "useSuspenseInfiniteQuery",
  "queryOptions",
  "infiniteQueryOptions",
]);

function returnsExplicitValue(fn: AstNode): boolean {
  const body = fn.body;
  if (!isAstNode(body)) return true;
  if (body.type !== "BlockStatement") {
    return !isUndefinedNode(body);
  }
  const state = { hasExitValue: false };
  walkAst(body, (child) => {
    if (
      child.type === "FunctionDeclaration" ||
      child.type === "FunctionExpression" ||
      child.type === "ArrowFunctionExpression"
    ) {
      return false;
    }
    if (child.type === "ReturnStatement") {
      if (child.argument !== null && child.argument !== undefined && !isUndefinedNode(child.argument)) {
        state.hasExitValue = true;
      }
    } else if (child.type === "ThrowStatement") {
      state.hasExitValue = true;
    }
    return undefined;
  });
  return state.hasExitValue;
}

export const noTanstackQueryVoidQueryFn: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow TanStack Query `queryFn` callbacks that return `undefined` or have no return value, which TanStack Query rejects at runtime.",
    },
    messages: {
      voidQueryFn:
        "`queryFn` must return a defined value (or `null`); returning `undefined` causes TanStack Query to fail at runtime.",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        const name = callee?.type === "MemberExpression" ? getMemberPropertyName(callee) : getIdentifierName(callee);
        if (name === undefined || !QUERY_CALLERS.has(name)) return;

        const firstArg = unwrapExpression(node.arguments?.[0]);
        if (firstArg?.type !== "ObjectExpression") return;
        const queryFnProp = getObjectProperty(firstArg, "queryFn");
        if (queryFnProp === undefined || !isAstNode(queryFnProp.value)) return;
        const fn = unwrapExpression(queryFnProp.value);
        if (fn === undefined || (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression")) return;

        if (!returnsExplicitValue(fn)) {
          context.report({ node: fn, messageId: "voidQueryFn" });
        }
      },
    };
  },
};
