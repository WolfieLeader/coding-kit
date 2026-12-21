import { getIdentifierName, getMemberPropertyName, unwrapExpression, type AstNode, type RuleModule } from "../ast.ts";

const COMPONENT_NAME = /^[A-Z][A-Za-z0-9]*$/;
const STABLE_HOOKS = new Set(["useState", "useRef", "useMemo"]);

function getFunctionName(fn: AstNode): string | undefined {
  if (fn.type === "FunctionDeclaration") return getIdentifierName(fn.id);
  const parent = fn.parent;
  if (parent?.type === "VariableDeclarator" && parent.init === fn) {
    return getIdentifierName(parent.id);
  }
  return getIdentifierName(fn.id);
}

function isInsideStableHookInitializer(node: AstNode, boundaryFn: AstNode): boolean {
  for (let cur = node.parent; cur !== null && cur !== undefined && cur !== boundaryFn; cur = cur.parent) {
    if (cur.type === "CallExpression") {
      const callee = unwrapExpression(cur.callee);
      const name = callee?.type === "MemberExpression" ? getMemberPropertyName(callee) : getIdentifierName(callee);
      if (name !== undefined && STABLE_HOOKS.has(name)) {
        return true;
      }
    }
  }
  return false;
}

function findEnclosingReactComponent(node: AstNode): AstNode | undefined {
  for (let cur = node.parent; cur !== null && cur !== undefined; cur = cur.parent) {
    if (
      cur.type === "FunctionDeclaration" ||
      cur.type === "FunctionExpression" ||
      cur.type === "ArrowFunctionExpression"
    ) {
      const name = getFunctionName(cur);
      if (name !== undefined && COMPONENT_NAME.test(name)) {
        return cur;
      }
      // Stop at inner helper/callback if it is inside a stable hook initializer.
      const parent = cur.parent;
      if (parent?.type === "CallExpression") {
        const callee = unwrapExpression(parent.callee);
        const callName =
          callee?.type === "MemberExpression" ? getMemberPropertyName(callee) : getIdentifierName(callee);
        if (callName !== undefined && STABLE_HOOKS.has(callName)) {
          return undefined;
        }
      }
    }
  }
  return undefined;
}

export const useTanstackQueryStableClient: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow constructing `new QueryClient()` directly inside a React component render body, which resets the entire cache on every render.",
    },
    messages: {
      unstableClient:
        "`new QueryClient()` inside a React component recreates the cache on every render and triggers refetch storms. Create it at router/app setup or inside `useState(() => new QueryClient())`.",
    },
    schema: [],
  },
  create(context) {
    return {
      NewExpression(node) {
        if (getIdentifierName(unwrapExpression(node.callee)) !== "QueryClient") return;
        const component = findEnclosingReactComponent(node);
        if (component === undefined) return;
        if (isInsideStableHookInitializer(node, component)) return;
        context.report({ node, messageId: "unstableClient" });
      },
    };
  },
};
