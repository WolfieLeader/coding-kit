import {
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getStringValue,
  isAstNode,
  unwrapExpression,
  type AstNode,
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
  if (target === undefined) return false;
  if (getIdentifierName(target) === "req") return true;
  if (target.type === "MemberExpression") {
    const prop = getMemberPropertyName(target);
    if (prop === "req") return true;
    if (prop === "raw" && isRequestObject(target.object)) return true;
  }
  return false;
}

function isPathArgument(arg: AstNode | undefined): boolean {
  const str = getStringValue(arg);
  return str !== undefined && str.startsWith("/");
}

function isMissingRequiredTrueOnBody(createRouteArg: AstNode | undefined): AstNode | undefined {
  const obj = unwrapExpression(createRouteArg);
  if (obj?.type !== "ObjectExpression") return undefined;
  const reqProp = getObjectProperty(obj, "request");
  const reqObj = isAstNode(reqProp?.value) ? unwrapExpression(reqProp.value) : undefined;
  if (reqObj?.type !== "ObjectExpression") return undefined;
  const bodyProp = getObjectProperty(reqObj, "body");
  const bodyObj = isAstNode(bodyProp?.value) ? unwrapExpression(bodyProp.value) : undefined;
  if (bodyObj?.type !== "ObjectExpression") return undefined;
  if ((bodyObj.properties ?? []).some((p) => p.type === "SpreadElement")) return undefined;

  const requiredProp = getObjectProperty(bodyObj, "required");
  const requiredVal = isAstNode(requiredProp?.value) ? unwrapExpression(requiredProp.value) : undefined;
  if (requiredVal?.type === "Literal" && requiredVal.value === true) return undefined;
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
            const badBody = isMissingRequiredTrueOnBody(args[0]);
            if (badBody !== undefined) {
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
          const hasRoutePath = method === "on" ? isPathArgument(args[1]) : isPathArgument(args[0]);
          if (hasRoutePath && args.length >= 2) {
            context.report({ node, messageId: "rawVerb", data: { method } });
          }
        }
      },
    };
  },
};
