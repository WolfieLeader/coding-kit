import { getIdentifierName, getPropertyName, unwrapExpression, type AstNode, type RuleModule } from "../ast.ts";

const ROUTE_CREATORS = new Set([
  "createFileRoute",
  "createRootRoute",
  "createRootRouteWithContext",
  "createRoute",
  "createLazyFileRoute",
]);

/**
 * TypeScript infers each option from the ones above it, so `context` before `loaderDeps` or after `beforeLoad` loses
 * its type. From `sortRules` in `@tanstack/eslint-plugin-router` 1.163.0; options in one group take any order.
 */
const PROPERTY_ORDER: readonly (readonly string[])[] = [
  ["params", "validateSearch"],
  ["search"],
  ["loaderDeps", "ssr"],
  ["context"],
  ["beforeLoad"],
  ["loader"],
  ["onEnter", "onStay", "onLeave", "head", "scripts", "headers", "remountDeps"],
];

const ORDER_INDEX = new Map<string, number>(PROPERTY_ORDER.flatMap((group, idx) => group.map((key) => [key, idx])));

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
        "Enforce TanStack Router route option property order (`params`/`validateSearch` -> `search` -> `loaderDeps`/`ssr` -> `context` -> `beforeLoad` -> `loader` -> `head` and the rest) so TypeScript infers route types cleanly.",
    },
    messages: {
      outOfOrder:
        "Route option `{{current}}` must appear before `{{previous}}` in TanStack Router route definitions (`params`/`validateSearch` -> `search` -> `loaderDeps`/`ssr` -> `context` -> `beforeLoad` -> `loader` -> `head` and the rest).",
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
