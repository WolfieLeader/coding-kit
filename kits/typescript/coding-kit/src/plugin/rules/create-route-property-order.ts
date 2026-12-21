import { getIdentifierName, getPropertyName, unwrapExpression, type AstNode, type RuleModule } from "../ast.ts";

const ROUTE_CREATORS = new Set([
  "createFileRoute",
  "createRootRoute",
  "createRootRouteWithContext",
  "createRoute",
  "createLazyFileRoute",
]);

/**
 * Canonical execution & type-inference order required by TanStack Router so TypeScript
 * infers search params, route context, and loaderDeps without circular inference errors.
 */
const PROPERTY_ORDER: readonly string[] = [
  "params",
  "validateSearch",
  "search",
  "beforeLoad",
  "loaderDeps",
  "context",
  "loader",
];

const ORDER_INDEX = new Map<string, number>(PROPERTY_ORDER.map((key, idx) => [key, idx]));

function isRouteOptionsCall(node: AstNode): AstNode | undefined {
  const callee = unwrapExpression(node.callee);
  if (callee === undefined) return undefined;

  // Direct: createRootRoute({ ... }), createRoute({ ... })
  const directName = getIdentifierName(callee);
  if (directName !== undefined && ROUTE_CREATORS.has(directName)) {
    const firstArg = unwrapExpression(node.arguments?.[0]);
    return firstArg?.type === "ObjectExpression" ? firstArg : undefined;
  }

  // Curried: createFileRoute("/path")({ ... }), createRootRouteWithContext<Ctx>()({ ... })
  if (callee.type === "CallExpression") {
    const innerName = getIdentifierName(unwrapExpression(callee.callee));
    if (innerName !== undefined && ROUTE_CREATORS.has(innerName)) {
      const firstArg = unwrapExpression(node.arguments?.[0]);
      return firstArg?.type === "ObjectExpression" ? firstArg : undefined;
    }
  }

  return undefined;
}

export const createRoutePropertyOrder: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Enforce TanStack Router route option property order (`params` -> `validateSearch` -> `search` -> `beforeLoad` -> `loaderDeps` -> `context` -> `loader`) so TypeScript infers route types cleanly.",
    },
    messages: {
      outOfOrder:
        "Route option `{{current}}` must appear before `{{previous}}` in TanStack Router route definitions (`params` -> `validateSearch` -> `search` -> `beforeLoad` -> `loaderDeps` -> `context` -> `loader`).",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        const optionsObj = isRouteOptionsCall(node);
        if (optionsObj === undefined) return;

        let maxOrder = -1;
        let maxPropName = "";
        for (const prop of optionsObj.properties ?? []) {
          if (prop.type !== "Property") continue;
          const name = getPropertyName(prop.key, Boolean(prop.computed));
          if (name === undefined) continue;
          const order = ORDER_INDEX.get(name);
          if (order === undefined) continue;

          if (order < maxOrder) {
            context.report({
              node: prop,
              messageId: "outOfOrder",
              data: { current: name, previous: maxPropName },
            });
          } else {
            maxOrder = order;
            maxPropName = name;
          }
        }
      },
    };
  },
};
