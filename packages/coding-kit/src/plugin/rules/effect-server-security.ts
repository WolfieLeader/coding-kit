import {
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  hasSpreadElement,
  isAstNode,
  resolveConstExpr,
  resolveStaticBoolean,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const EFFECT_HTTP_SOURCE = /^(?:effect\/http(?:-api)?|@effect\/platform-(?:node|bun|browser))(?:\/|$)/;
const CORS_OWNERS = new Set(["HttpMiddleware", "HttpRouter"]);
// The web handlers that build Layers; `HttpEffect.toWebHandler` only wraps an Effect and costs nothing per call.
const LAYER_WEB_HANDLERS = new Set([
  "HttpRouter.toWebHandler",
  "HttpEffect.toWebHandlerLayer",
  "HttpEffect.toWebHandlerLayerWith",
]);
const BUN_SERVER_METHODS = new Set(["make", "layer", "layerServer"]);

function calleeOwnerAndMethod(node: AstNode): {
  readonly owner: string | undefined;
  readonly method: string | undefined;
} {
  const callee = unwrapExpression(node.callee);
  if (callee?.type !== "MemberExpression") return { owner: undefined, method: undefined };
  return { owner: getIdentifierName(unwrapExpression(callee.object)), method: getMemberPropertyName(callee) };
}

/** A predicate whose body is the literal `true` accepts every origin. */
function acceptsEveryOrigin(node: AstNode | null | undefined, context: RuleContext): boolean {
  const value = resolveConstExpr(node, context);
  if (value === undefined) return false;
  if (value.type === "ArrayExpression") {
    const elements = value.elements ?? [];
    return elements.length === 0 || elements.some((el) => getStringValue(el) === "*");
  }
  if (value.type === "ArrowFunctionExpression" || value.type === "FunctionExpression") {
    const body = isAstNode(value.body) ? unwrapExpression(value.body) : undefined;
    if (body?.type === "Literal") return body.value === true;
    const statements = getBlockStatements(body);
    const only = statements.length === 1 ? statements[0] : undefined;
    const returned = only?.type === "ReturnStatement" ? unwrapExpression(only.argument) : undefined;
    return returned?.type === "Literal" && returned.value === true;
  }
  return false;
}

/** True inside a `fetch` method or property function, which runs once per request. */
function isInsideFetchHandler(node: AstNode): boolean {
  for (let current = node.parent; current !== null && current !== undefined; current = current.parent) {
    if (current.type !== "FunctionExpression" && current.type !== "ArrowFunctionExpression") continue;
    const holder = current.parent;
    if (
      (holder?.type === "Property" || holder?.type === "MethodDefinition") &&
      getPropertyName(holder.key, Boolean(holder.computed)) === "fetch"
    ) {
      return true;
    }
  }
  return false;
}

export const effectServerSecurity: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Enforce Effect HTTP server safety: no CORS that sends credentials to any origin, web handlers built once and not per request, and an explicit Bun idle timeout.",
    },
    messages: {
      corsCredentialsAnyOrigin:
        '`credentials: true` with no `allowedOrigins`, `[]`, `"*"` or a predicate that returns `true` either sends `*` (browsers refuse it with credentials) or reflects every origin with credentials. List the allowed origins.',
      webHandlerPerRequest:
        '`toWebHandler` inside `fetch` builds the app\'s Layers on every request and never disposes them. Build it once at module scope (on Workers, read bindings with `import { env } from "cloudflare:workers"`) and call its `handler` in `fetch`.',
      bunIdleTimeout:
        "Effect sets Bun's `idleTimeout` to 0, so idle keep-alive connections and clients that stop reading stay open forever. Set `idleTimeout` in seconds (at most 255), or write `idleTimeout: 0` when a proxy in front enforces one.",
    },
    schema: [],
  },
  create(context) {
    let importsEffectHttp = false;

    return {
      ImportDeclaration(node) {
        const source = getStringValue(node.source);
        if (source !== undefined && EFFECT_HTTP_SOURCE.test(source)) importsEffectHttp = true;
      },
      CallExpression(node) {
        if (!importsEffectHttp) return;
        const { owner, method } = calleeOwnerAndMethod(node);
        if (owner === undefined || method === undefined) return;

        if (method === "cors" && CORS_OWNERS.has(owner)) {
          const options = resolveConstExpr(node.arguments?.[0], context);
          if (options?.type !== "ObjectExpression") return;
          const credentials = getObjectProperty(options, "credentials");
          if (credentials === undefined || !isAstNode(credentials.value)) return;
          if (resolveStaticBoolean(credentials.value, context) !== true) return;
          const origins = getObjectProperty(options, "allowedOrigins");
          const everyOrigin =
            origins === undefined
              ? !hasSpreadElement(options)
              : isAstNode(origins.value) && acceptsEveryOrigin(origins.value, context);
          if (everyOrigin) context.report({ node: options, messageId: "corsCredentialsAnyOrigin" });
          return;
        }

        if (LAYER_WEB_HANDLERS.has(`${owner}.${method}`)) {
          if (isInsideFetchHandler(node)) context.report({ node, messageId: "webHandlerPerRequest" });
          return;
        }

        if (owner === "BunHttpServer" && BUN_SERVER_METHODS.has(method)) {
          const options = resolveConstExpr(node.arguments?.[0], context);
          if (options?.type !== "ObjectExpression" || hasSpreadElement(options)) return;
          if (getObjectProperty(options, "idleTimeout") === undefined) {
            context.report({ node: options, messageId: "bunIdleTimeout" });
          }
        }
      },
    };
  },
};
