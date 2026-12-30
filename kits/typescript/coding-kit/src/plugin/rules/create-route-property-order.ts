import {
  findVariable,
  getIdentifierName,
  getPropertyName,
  importedName,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const ROUTE_CREATORS = new Set(["createFileRoute", "createRootRoute", "createRootRouteWithContext", "createRoute"]);
const PACKAGES = new Set(["@tanstack/react-router", "@tanstack/router-core"]);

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

/** One of TanStack Router's, also by another name. With `verboseFileRoutes: false`, `createFileRoute` needs no import. */
function createsRoute(callee: AstNode | undefined, context: RuleContext): boolean {
  const { from = "", name } = importedName(callee, context) ?? {};
  if (name !== undefined) return PACKAGES.has(from) && ROUTE_CREATORS.has(name);
  return ROUTE_CREATORS.has(getIdentifierName(callee) ?? "") && callee !== undefined && !findVariable(callee, context);
}

/** The options in `createRoute({ … })`, and in `createFileRoute("/path")({ … })`. */
function routeOptions(node: AstNode, context: RuleContext): AstNode | undefined {
  const callee = unwrapExpression(node.callee);
  const creator = callee?.type === "CallExpression" ? unwrapExpression(callee.callee) : callee;
  if (!createsRoute(creator, context)) return undefined;
  const options = resolveConstExpr(node.arguments?.[0], context);
  return options?.type === "ObjectExpression" ? options : undefined;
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
        const optionsObj = routeOptions(node, context);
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
