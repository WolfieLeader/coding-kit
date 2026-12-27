import { FUNCTION_TYPES, getIdentifierName, nameOf, unwrapExpression, type AstNode, type RuleModule } from "../ast.ts";

const COMPONENT_NAME = /^[A-Z][A-Za-z0-9]*$/;
const WRAPPERS = new Set(["forwardRef", "memo"]);
const STABLE_HOOKS = new Set(["useState", "useRef", "useMemo"]);

/** The name that JSX uses for a function, also for `const App = memo(() => …)`. */
function getFunctionName(fn: AstNode): string | undefined {
  let made = fn;
  while (made.parent?.type === "CallExpression" && WRAPPERS.has(nameOf(made.parent.callee) ?? "")) made = made.parent;
  return (made.parent?.type === "VariableDeclarator" ? nameOf(made.parent.id) : undefined) ?? getIdentifierName(fn.id);
}

function isInsideStableHookInitializer(node: AstNode, boundaryFn: AstNode): boolean {
  for (let cur = node.parent; cur !== null && cur !== undefined && cur !== boundaryFn; cur = cur.parent) {
    if (cur.type === "CallExpression") {
      if (STABLE_HOOKS.has(nameOf(cur.callee) ?? "")) return true;
    }
  }
  return false;
}

function findEnclosingReactComponent(node: AstNode): AstNode | undefined {
  for (let cur = node.parent; cur !== null && cur !== undefined; cur = cur.parent) {
    if (FUNCTION_TYPES.has(cur.type)) {
      const name = getFunctionName(cur);
      if (name !== undefined && COMPONENT_NAME.test(name)) {
        return cur;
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
        // Only a Server Component can be async, and it renders once per request.
        if (component === undefined || component.async === true) return;
        if (isInsideStableHookInitializer(node, component)) return;
        context.report({ node, messageId: "unstableClient" });
      },
    };
  },
};
