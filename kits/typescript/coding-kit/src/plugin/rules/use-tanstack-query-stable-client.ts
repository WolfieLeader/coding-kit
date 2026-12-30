import {
  enclosingFunction,
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  importedName,
  nameOf,
  returnedValues,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const PACKAGES = new Set(["@tanstack/query-core", "@tanstack/react-query"]);
/** A component, or a hook: React runs both again on every render. */
const RENDERS = /^(?:[A-Z]|use[A-Z])/;
const WRAPPERS = new Set(["forwardRef", "memo"]);

/** TanStack Query's own, also by another name. One that nothing in the file declares comes from an auto-import. */
function isQueryClient(callee: AstNode | undefined, context: RuleContext): boolean {
  const { from = "", name } = importedName(callee, context) ?? {};
  if (name !== undefined) return name === "QueryClient" && PACKAGES.has(from);
  return getIdentifierName(callee) === "QueryClient" && callee !== undefined && !findVariable(callee, context);
}

/** Whether React runs this function on every render: `App`, `useClient`, `memo(() => …)`, or a default export with JSX. */
function isRendered(fn: AstNode): boolean {
  let made = fn;
  while (made.parent?.type === "CallExpression" && WRAPPERS.has(nameOf(made.parent.callee) ?? "")) made = made.parent;
  const name = made.parent?.type === "VariableDeclarator" ? nameOf(made.parent.id) : getIdentifierName(fn.id);
  if (name !== undefined) return RENDERS.test(name);
  const isDefault = made.parent?.type === "ExportDefaultDeclaration";
  return isDefault && returnedValues(fn).some((value) => unwrapExpression(value)?.type.startsWith("JSX") === true);
}

/** `ref.current ??= new QueryClient()`, or in an `if`: made once, as React's docs do it. */
function isKeptInRef(node: AstNode, fn: AstNode): boolean {
  const { parent } = node;
  if (parent?.type !== "AssignmentExpression" || getMemberPropertyName(unwrapExpression(parent.left)) !== "current") {
    return false;
  }
  if (parent.operator === "??=") return true;
  let around = parent.parent;
  while (around != null && around !== fn && around.type !== "IfStatement") around = around.parent;
  return around?.type === "IfStatement";
}

export const useTanstackQueryStableClient: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow constructing `new QueryClient()` during the render of a React component or hook, which resets the entire cache on every render.",
    },
    messages: {
      unstableClient:
        "`new QueryClient()` in a React component or hook recreates the cache on every render and triggers refetch storms. Create it at router/app setup or inside `useState(() => new QueryClient())`; `useRef(new QueryClient())` makes one each time too, and React may drop what `useMemo` keeps.",
    },
    schema: [],
  },
  create(context) {
    return {
      NewExpression(node) {
        if (!isQueryClient(unwrapExpression(node.callee), context)) return;
        let fn = enclosingFunction(node);
        // `useMemo(() => new QueryClient(), [id])`. Any other callback runs on its own time.
        if (fn?.parent?.type === "CallExpression" && nameOf(fn.parent.callee) === "useMemo") fn = enclosingFunction(fn);
        // Only a Server Component can be async, and it renders once per request.
        if (fn === undefined || fn.async === true || !isRendered(fn) || isKeptInRef(node, fn)) return;
        context.report({ node, messageId: "unstableClient" });
      },
    };
  },
};
