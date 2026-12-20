import {
  createModuleImportTracker,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  hasSpreadElement,
  isAstNode,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const ASTRO_ACTIONS = new Set(["astro:actions"]);

/** True when an Astro Action handler reads its first parameter, the request input. */
function actionHandlerReadsInput(handler: AstNode | undefined, context: RuleContext): boolean {
  const fn = unwrapExpression(handler);
  if (fn?.type !== "ArrowFunctionExpression" && fn?.type !== "FunctionExpression") return false;
  const input = fn.params?.[0];
  if (input?.type === "ObjectPattern" || input?.type === "ArrayPattern") return true;
  const name = getIdentifierName(input);
  if (name === undefined || name.startsWith("_")) return false;
  const variable = context.sourceCode.getDeclaredVariables?.(fn).find((v) => v.name === name);
  return variable === undefined || variable.references.length > 0;
}

/** `defineAction({ handler })` with no `input`: Astro passes the raw JSON or FormData to the handler. */
function isUnvalidatedAction(node: AstNode, context: RuleContext): boolean {
  const options = resolveConstExpr(node.arguments?.[0], context);
  if (options?.type !== "ObjectExpression" || hasSpreadElement(options)) return false;
  if (getObjectProperty(options, "input") !== undefined) return false;
  const handler = getObjectProperty(options, "handler")?.value;
  return actionHandlerReadsInput(isAstNode(handler) ? handler : undefined, context);
}

function handlerReadsDataParam(handlerArg: AstNode | undefined): boolean {
  const fn = unwrapExpression(handlerArg);
  if (fn === undefined) return false;
  if (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression") return false;
  const firstParam = fn.params?.[0];
  if (firstParam === undefined) return false;

  if (firstParam.type === "ObjectPattern") {
    for (const prop of firstParam.properties ?? []) {
      if (prop.type === "Property" && getPropertyName(prop.key, Boolean(prop.computed)) === "data") {
        return true;
      }
      if (prop.type === "RestElement") return true;
    }
    return false;
  }

  // `handler((ctx) => ...)` — check if `ctx.data` is referenced via source text (cheap & safe).
  const paramName = getIdentifierName(firstParam);
  return paramName !== undefined;
}

export const tanstackStartServerFnValidator: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require `.validator(...)` on TanStack Start `createServerFn` handlers that read input `data`, flag removed pre-1.0 `.inputValidator(...)`, and require `input` on Astro Actions whose handler reads its input.",
    },
    messages: {
      missingValidator:
        "Server function `createServerFn().handler(...)` reads untrusted input without `.validator(...)`. Validate input with the package's schema before `.handler(...)`.",
      missingActionInput:
        "Astro Action `defineAction(...)` reads its input without `input`. Actions are public endpoints, so Astro passes the raw request to the handler; declare `input` with a schema from `astro/zod` so Astro validates it first.",
      staleInputValidator:
        "TanStack Start v1 stabilized `.validator(...)` (replacing `.inputValidator(...)`). Rename `.inputValidator(...)` to `.validator(...)`.",
    },
    schema: [],
  },
  create(context) {
    const actions = createModuleImportTracker(ASTRO_ACTIONS);
    return {
      ImportDeclaration(node) {
        actions.onImportDeclaration(node);
      },
      CallExpression(node) {
        if (actions.resolveCallName(node.callee, context) === "defineAction") {
          if (isUnvalidatedAction(node, context)) context.report({ node, messageId: "missingActionInput" });
          return;
        }
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);
        if (method !== "handler" && method !== "inputValidator") return;

        // Walk the fluent chain back to find `createServerFn`.
        let cur = unwrapExpression(callee.object);
        let hasValidator = false;
        let isServerFnChain = false;
        for (let depth = 0; depth < 8 && cur !== undefined; depth += 1) {
          if (cur.type === "CallExpression") {
            const innerCallee = unwrapExpression(cur.callee);
            if (getIdentifierName(innerCallee) === "createServerFn") {
              isServerFnChain = true;
              break;
            }
            if (innerCallee?.type === "MemberExpression") {
              const chainMethod = getMemberPropertyName(innerCallee);
              if (chainMethod === "validator" || chainMethod === "inputValidator") {
                hasValidator = true;
              }
              cur = unwrapExpression(innerCallee.object);
              continue;
            }
          }
          break;
        }

        if (!isServerFnChain) return;

        if (method === "inputValidator") {
          context.report({ node: callee.property ?? node, messageId: "staleInputValidator" });
          return;
        }

        if (!hasValidator && handlerReadsDataParam(node.arguments?.[0])) {
          const fn = unwrapExpression(node.arguments?.[0]);
          const firstParam = fn?.params?.[0];
          if (firstParam?.type === "Identifier") {
            const paramName = getIdentifierName(firstParam);
            const bodyText = isAstNode(fn?.body) ? context.sourceCode.getText(fn.body) : "";
            if (paramName !== undefined && !bodyText.includes(`${paramName}.data`)) {
              return;
            }
          }
          context.report({ node, messageId: "missingValidator" });
        }
      },
    };
  },
};
