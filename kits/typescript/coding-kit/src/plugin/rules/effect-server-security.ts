import {
  allowsAnyOrigin,
  bindingOf,
  enclosingFunction,
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  hasSpreadElement,
  importedName,
  isAstNode,
  mentionsInCode,
  nameOf,
  resolveConstExpr,
  resolveStaticBoolean,
  resolveStaticString,
  someNode,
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

/** `HttpRouter` and `cors` for `HttpRouter.cors`, `Router.cors` under another name, and a `cors` that is imported by itself. */
function calleeOwnerAndMethod(
  node: AstNode,
  context: RuleContext,
): { readonly owner?: string | undefined; readonly method?: string | undefined } {
  const callee = unwrapExpression(node.callee);
  const { from, name = "" } = importedName(callee, context) ?? {};
  if (from === undefined) {
    return callee?.type === "MemberExpression"
      ? { owner: nameOf(callee.object), method: getMemberPropertyName(callee) }
      : {};
  }
  if (!EFFECT_HTTP_SOURCE.test(from)) return {};
  const [method, owner = from.split("/").at(-1)] = name.split(".").toReversed();
  return { owner, method };
}

/** Effect reads an empty `allowedOrigins` list as every origin. */
function acceptsEveryOrigin(node: AstNode | null | undefined, context: RuleContext): boolean {
  const value = resolveConstExpr(node, context);
  return (value?.type === "ArrayExpression" && (value.elements ?? []).length === 0) || allowsAnyOrigin(value, context);
}

const VERB = /^(?:DELETE|GET|HEAD|OPTIONS|PATCH|POST|PUT)$/;
const ROUTES = /^(?:all|delete|get|mount|on|options|patch|post|put|use)$/;

/** Whether a function, or its name, stands where a server calls it for each request. */
function answersRequests(place: AstNode, context: RuleContext): boolean {
  const { parent } = place;
  if (parent?.type === "Property" || parent?.type === "MethodDefinition") {
    return getPropertyName(parent.key, Boolean(parent.computed)) === "fetch";
  }
  if (parent?.type === "ExportSpecifier") return VERB.test(getPropertyName(parent.exported) ?? "");
  // `app.all("/api/*", (c) => …)`.
  if (parent?.type !== "CallExpression" || parent.callee === place) return false;
  return (
    ROUTES.test(getMemberPropertyName(unwrapExpression(parent.callee)) ?? "") &&
    resolveStaticString(parent.arguments?.[0], context)?.startsWith("/") === true
  );
}

/** Whether a function runs once per request: a `fetch`, an exported `GET`, or the handler of a route, also by its name. */
function runsPerRequest(fn: AstNode, context: RuleContext): boolean {
  const name = bindingOf(fn);
  const declaration = fn.type === "FunctionDeclaration" ? fn : fn.parent?.parent;
  const isExported = declaration?.parent?.type === "ExportNamedDeclaration";
  if (isExported && VERB.test(getIdentifierName(name) ?? "")) return true;
  const uses = name === undefined ? [] : (findVariable(name, context)?.references ?? []);
  return [fn, ...uses.map(({ identifier }) => identifier)].some((place) => answersRequests(place, context));
}

function isInsideRequest(node: AstNode, context: RuleContext): boolean {
  for (let fn = enclosingFunction(node); fn !== undefined; fn = enclosingFunction(fn)) {
    if (runsPerRequest(fn, context)) return true;
  }
  return false;
}

/** Whether a call is this function of `Layer` or `Effect`: `Layer.provide`, and `provide` of `effect/Layer`. */
function isEffectCall(node: AstNode, module: string, method: string, context: RuleContext): boolean {
  const callee = unwrapExpression(node.callee);
  const { from, name } = importedName(callee, context) ?? {};
  if (from === `effect/${module}`) return name === method;
  if (from !== undefined) return from === "effect" && name === `${module}.${method}`;
  return getIdentifierName(unwrapExpression(callee?.object)) === module && getMemberPropertyName(callee) === method;
}

/** Whether a Layer sets `MaxBodySize`: by itself, in a list, or merged with others. */
function limitsBody(node: AstNode | null | undefined, context: RuleContext, depth = 6): boolean {
  const layer = resolveConstExpr(node, context);
  if (layer === undefined || depth === 0) return false;
  const holds = (part: AstNode | null | undefined): boolean => limitsBody(part, context, depth - 1);
  if (layer.type === "ArrayExpression") return (layer.elements ?? []).some(holds);
  if (layer.type !== "CallExpression") return false;
  const args = layer.arguments ?? [];
  if (nameOf(args[0]) === "MaxBodySize") return true;
  const callee = unwrapExpression(layer.callee);
  // `Layer.succeed(MaxBodySize)(1_000_000)`.
  return callee?.type === "CallExpression"
    ? holds(callee)
    : /^merge(?:All)?$/.test(nameOf(callee) ?? "") && args.some(holds);
}

/** `HttpClient.get`, whatever name the import has here. */
function httpName(node: AstNode | null | undefined, context: RuleContext): string {
  const { from = "", name = "" } = importedName(node, context) ?? {};
  if (!EFFECT_HTTP_SOURCE.test(from)) return "";
  return name.includes(".") ? name : `${from.split("/").at(-1) ?? ""}.${name}`;
}

/** `client` after `const client = yield* HttpClient.HttpClient`, also with a `.pipe(…)` behind it. */
function isClient(node: AstNode | null | undefined, context: RuleContext): boolean {
  const value = resolveConstExpr(node, context);
  return (
    value?.type === "YieldExpression" &&
    someNode([value], (part) => part.type === "MemberExpression" && httpName(part, context) === "HttpClient.HttpClient")
  );
}

/** `FetchHttpClient.layer` and `NodeHttpClient.layerUndici`: neither gives up on a server that doesn't answer. */
const CLIENT_LAYER = /^(?:Bun|Fetch|Node)HttpClient\.layer/;
const TIMEOUT = /timeout|deadline|AbortSignal/i;
const SENDS_REQUEST = /^(?:del|execute|get|head|options|patch|post|put)$/;
/** A file that builds a client of its own passes requests on, and the caller sets the deadline. */
const BUILDS_CLIENT = /\bHttpClient\.(?:make|makeWith|transform|transformResponse)\b/;

export const effectServerSecurity: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Enforce Effect HTTP server safety: no CORS that sends credentials to any origin, web handlers built once and not per request, a body limit that is not ignored, a deadline on what the HTTP client asks, and an explicit Bun idle timeout.",
    },
    messages: {
      corsCredentialsAnyOrigin:
        '`credentials: true` with no `allowedOrigins`, `[]`, `"*"` or a predicate that returns `true` either sends `*` (browsers refuse it with credentials) or reflects every origin with credentials. So does one that asks `endsWith("example.com")`, which `evil-example.com` passes: ask for `.example.com`. List the allowed origins.',
      webHandlerPerRequest:
        '`toWebHandler` inside `fetch` builds the app\'s Layers on every request and never disposes them. Build it once at module scope (on Workers, read bindings with `import { env } from "cloudflare:workers"`) and call its `handler` in `fetch`.',
      bodySizeIgnored:
        "`Layer.provide` drops this `MaxBodySize` without an error, so the server still reads a body of any size. Use `Layer.provideMerge(…)`, or set it in the `middleware` option of `toWebHandler`.",
      clientWithoutDeadline:
        "`{{name}}` sets no deadline, so a server that never answers holds this request open for an hour or longer. Put `HttpClient.timeout(…)` on the client, or `Effect.timeout(…)` on the request.",
      bunIdleTimeout:
        "Effect sets Bun's `idleTimeout` to 0, so idle keep-alive connections and clients that stop reading stay open forever. Set `idleTimeout` in seconds (at most 255), or write `idleTimeout: 0` when a proxy in front enforces one.",
    },
    schema: [],
  },
  create(context) {
    let importsEffectHttp = false;
    let sendsRequest = false;
    let client: { readonly node: AstNode; readonly name: string } | undefined;

    return {
      ImportDeclaration(node) {
        const source = getStringValue(node.source);
        if (source !== undefined && EFFECT_HTTP_SOURCE.test(source)) importsEffectHttp = true;
      },
      MemberExpression(node) {
        if (!importsEffectHttp) return;
        const full = httpName(node, context);
        if (SENDS_REQUEST.test(getMemberPropertyName(node) ?? "")) {
          sendsRequest ||= full.startsWith("HttpClient.") || isClient(node.object, context);
        }
        if (CLIENT_LAYER.test(full)) client ??= { node, name: full };
      },
      "Program:exit"() {
        // Where the client is made in another file, that one may set the deadline.
        if (client === undefined || !sendsRequest || mentionsInCode(TIMEOUT, context)) return;
        if (mentionsInCode(BUILDS_CLIENT, context)) return;
        context.report({ node: client.node, messageId: "clientWithoutDeadline", data: { name: client.name } });
      },
      CallExpression(node) {
        if (!importsEffectHttp) return;
        if (isEffectCall(node, "Layer", "provide", context)) {
          const given = node.arguments?.at(-1);
          if (limitsBody(given, context)) context.report({ node: given ?? node, messageId: "bodySizeIgnored" });
          return;
        }
        const { owner, method } = calleeOwnerAndMethod(node, context);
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
          if (isInsideRequest(node, context)) context.report({ node, messageId: "webHandlerPerRequest" });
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
