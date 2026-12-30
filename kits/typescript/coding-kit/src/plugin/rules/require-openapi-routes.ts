import {
  functionOf,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getStringValue,
  importedName,
  isAstNode,
  nameOf,
  resolveConstExpr,
  resolveStaticBoolean,
  resolveStaticString,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const RAW_HONO_VERBS = new Set(["get", "post", "put", "patch", "delete", "options", "all", "on"]);

const RAW_REQ_READS = new Set([
  "json",
  "parseBody",
  "formData",
  "text",
  "arrayBuffer",
  "bytes",
  "blob",
  "query",
  "queries",
  "param",
]);

interface RequireOpenapiRoutesOptions {
  readonly requireOpenapiVerbs?: boolean;
  readonly forbidRawRequestReads?: boolean;
  readonly requireBodyFlag?: boolean;
}

function isHonoImportSource(source: string): boolean {
  return source === "hono" || source.startsWith("hono/") || source === "@hono/zod-openapi";
}

function isRequestObject(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  const name = getMemberPropertyName(target) ?? getIdentifierName(target);
  return name === "req" || (name === "raw" && isRequestObject(target?.object));
}

/** `"/users"`, a const that holds it, and the list of `app.on(["PUT"], ["/a", "/b"], …)`. */
function isPathArgument(arg: AstNode | null | undefined, context: RuleContext): boolean {
  const value = resolveConstExpr(arg, context);
  const paths = value?.type === "ArrayExpression" ? (value.elements ?? []) : [value];
  return paths.some((path) => resolveStaticString(path, context)?.startsWith("/") === true);
}

/** `app`, `usersRouter`, `api.routes`, and what `new Hono()` made. */
const ROUTER_NAME = /(?:^|[a-z_])(?:app|api|hono|router?|routes)$/i;

function isRouter(node: AstNode | null | undefined, context: RuleContext): boolean {
  const made = resolveConstExpr(node, context);
  if (made?.type === "NewExpression") return /Hono$/.test(nameOf(made.callee) ?? "");
  return ROUTER_NAME.test(nameOf(unwrapExpression(node)) ?? "");
}

/**
 * Whether the last argument handles requests. An HTTP client has `get` and `post` too, and gives them a body or options.
 */
function takesHandler(call: AstNode, context: RuleContext): boolean {
  const last = unwrapExpression(call.arguments?.at(-1));
  if (functionOf(last, context) !== undefined) return true;
  const isNamed = /^(?:CallExpression|Identifier|MemberExpression)$/.test(resolveConstExpr(last, context)?.type ?? "");
  return isNamed && isRouter(unwrapExpression(call.callee)?.object, context);
}

/** `defineHandler({ json: zUser })(…)` of Hono 5 checks what a request sends, as a route of `createRoute` does. */
function isDefinedHandler(node: AstNode, context: RuleContext): boolean {
  const call = resolveConstExpr(node, context);
  const callee = call?.type === "CallExpression" ? unwrapExpression(call.callee) : undefined;
  const { from, name } = importedName(callee?.type === "CallExpression" ? callee.callee : callee, context) ?? {};
  return from === "hono/handler" && name === "defineHandler";
}

function isMissingRequiredTrueOnBody(createRouteArg: AstNode | undefined, context: RuleContext): AstNode | undefined {
  const obj = resolveConstExpr(createRouteArg, context);
  if (obj?.type !== "ObjectExpression") return undefined;
  const reqProp = getObjectProperty(obj, "request");
  const reqObj = isAstNode(reqProp?.value) ? resolveConstExpr(reqProp.value, context) : undefined;
  if (reqObj?.type !== "ObjectExpression") return undefined;
  const bodyProp = getObjectProperty(reqObj, "body");
  const bodyObj = isAstNode(bodyProp?.value) ? resolveConstExpr(bodyProp.value, context) : undefined;
  if (bodyObj?.type !== "ObjectExpression") return undefined;
  if ((bodyObj.properties ?? []).some((p) => p.type === "SpreadElement")) return undefined;

  const requiredProp = getObjectProperty(bodyObj, "required");
  if (isAstNode(requiredProp?.value) && resolveStaticBoolean(requiredProp.value, context) === true) return undefined;
  return bodyObj;
}

export const requireOpenapiRoutes: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Enforce `@hono/zod-openapi` route discipline: register routes via `createRoute()` instead of raw Hono verbs, read inputs through `c.req.valid()`, and require `request.body.required: true`.",
    },
    messages: {
      rawVerb:
        "Register HTTP routes with `createRoute()` + `.openapi(route, handler)` instead of raw `.{{method}}()` so every route is schema-validated and in the OpenAPI document.",
      rawRead:
        "Read validated input via `c.req.valid(...)` instead of raw `req.{{method}}()`, which bypasses the OpenAPI Zod schema.",
      missingBodyRequired:
        "Set `required: true` on `createRoute({ request: { body } })`; without it, requests omitting `Content-Type` pass validation as an empty body.",
    },
    schema: [
      {
        type: "object",
        properties: {
          requireOpenapiVerbs: { type: "boolean" },
          forbidRawRequestReads: { type: "boolean" },
          requireBodyFlag: { type: "boolean" },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as RequireOpenapiRoutesOptions;
    const requireOpenapiVerbs = options.requireOpenapiVerbs !== false;
    const forbidRawRequestReads = options.forbidRawRequestReads !== false;
    const requireBodyFlag = options.requireBodyFlag !== false;

    let usesHono = false;
    /** Two routes can share one `const body`. */
    const reported = new Set<AstNode>();
    const createRouteNames = new Set<string>(["createRoute"]);

    return {
      ImportDeclaration(node) {
        const source = getStringValue(node.source);
        if (source === undefined || !isHonoImportSource(source)) return;
        usesHono = true;
        for (const spec of node.specifiers ?? []) {
          if (spec.type === "ImportSpecifier" && getIdentifierName(spec.imported) === "createRoute") {
            const local = getIdentifierName(spec.local);
            if (local !== undefined) createRouteNames.add(local);
          }
        }
      },
      CallExpression(node) {
        if (!usesHono) return;
        const callee = unwrapExpression(node.callee);
        const args = node.arguments ?? [];

        if (requireBodyFlag) {
          const directName = getIdentifierName(callee);
          if (directName !== undefined && createRouteNames.has(directName)) {
            const badBody = isMissingRequiredTrueOnBody(args[0], context);
            if (badBody !== undefined && !reported.has(badBody)) {
              reported.add(badBody);
              context.report({ node: badBody, messageId: "missingBodyRequired" });
            }
            return;
          }
        }

        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);
        if (method === undefined) return;

        if (forbidRawRequestReads && RAW_REQ_READS.has(method) && isRequestObject(callee.object)) {
          context.report({ node, messageId: "rawRead", data: { method } });
          return;
        }

        if (requireOpenapiVerbs && RAW_HONO_VERBS.has(method)) {
          const hasRoutePath = method === "on" ? isPathArgument(args[1], context) : isPathArgument(args[0], context);
          const isChecked = args.some((arg) => isDefinedHandler(arg, context));
          if (hasRoutePath && args.length >= 2 && !isChecked && takesHandler(node, context)) {
            context.report({ node, messageId: "rawVerb", data: { method } });
          }
        }
      },
    };
  },
};
