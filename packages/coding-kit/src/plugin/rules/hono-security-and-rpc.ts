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

const LEGACY_HONO_ADAPTERS: Readonly<Record<string, string>> = {
  "hono/cloudflare-pages": "@hono/cloudflare-workers",
  "hono/cloudflare-workers": "@hono/cloudflare-workers",
  "hono/bun": "@hono/bun",
  "hono/deno": "@hono/deno",
  "hono/vercel": "@hono/vercel",
};

function isBooleanTrue(raw: AstNode | null | undefined): boolean {
  const node = unwrapExpression(raw);
  return node?.type === "Literal" && node.value === true;
}

export const honoSecurityAndRpc: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Enforce Hono v5 security and adapter hygiene: block `cors({ origin: '*', credentials: true })`, require `HTTPException` handling in `onError`, and flag removed Hono v4 runtime adapter imports.",
    },
    messages: {
      wildcardCorsCredentials:
        "Never combine `origin: '*'` with `credentials: true` in Hono `cors()` — specify an explicit origin allowlist.",
      onErrorMissingHttpException:
        "Hono `onError` handler must check `err instanceof HTTPException` and return `err.getResponse()` so framework HTTP errors are not overwritten with 500s.",
      legacyAdapterImport:
        "Hono v5 moved `{{old}}` to `{{replacement}}`. Update the import to the standalone v5 adapter package.",
    },
    schema: [],
  },
  create(context) {
    let importsHono = false;

    return {
      ImportDeclaration(node) {
        const src = getStringValue(node.source);
        if (src === undefined) return;
        if (src === "hono" || src.startsWith("hono/") || src.startsWith("@hono/")) {
          importsHono = true;
        }
        const replacement = LEGACY_HONO_ADAPTERS[src];
        if (replacement !== undefined) {
          context.report({
            node: node.source ?? node,
            messageId: "legacyAdapterImport",
            data: { old: src, replacement },
          });
        }
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee === undefined) return;

        // 1. cors({ origin: "*", credentials: true })
        const directName = getIdentifierName(callee);
        if (directName === "cors") {
          const opt = unwrapExpression(node.arguments?.[0]);
          if (opt?.type === "ObjectExpression") {
            const originProp = getObjectProperty(opt, "origin");
            const credsProp = getObjectProperty(opt, "credentials");
            const originVal =
              originProp !== undefined && isAstNode(originProp.value) ? getStringValue(originProp.value) : undefined;
            const credsVal =
              credsProp !== undefined && isAstNode(credsProp.value) ? isBooleanTrue(credsProp.value) : false;
            if (originVal === "*" && credsVal) {
              context.report({ node: opt, messageId: "wildcardCorsCredentials" });
            }
          }
          return;
        }

        // 2. Hono `app.onError((err, c) => ...)` without `HTTPException` (never match `Effect.onError` or non-Hono files).
        if (importsHono && callee.type === "MemberExpression" && getMemberPropertyName(callee) === "onError") {
          const receiverName = getIdentifierName(unwrapExpression(callee.object));
          if (receiverName === "Effect") return;
          const handler = unwrapExpression(node.arguments?.[0]);
          if (
            handler !== undefined &&
            (handler.type === "ArrowFunctionExpression" || handler.type === "FunctionExpression") &&
            (handler.params?.length ?? 0) === 2
          ) {
            const bodyText = context.sourceCode.getText(handler);
            if (!/\bHTTPException\b/.test(bodyText)) {
              context.report({ node: handler, messageId: "onErrorMissingHttpException" });
            }
          }
        }
      },
    };
  },
};
