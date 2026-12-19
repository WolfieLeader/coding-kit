import {
  createModuleImportTracker,
  getIdentifierName,
  getMemberPropertyName,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const ZOD_MODULES = new Set(["zod", "zod/v4", "zod/mini", "zod/v4-mini"]);
const LEGACY_STRING_FORMATS = new Set(["email", "uuid", "url", "cuid", "cuid2", "ulid", "ip", "ipv4", "ipv6", "cidr"]);

function isSafeParseCall(node: AstNode): { readonly method: "safeParse" | "safeParseAsync" } | undefined {
  if (node.type !== "CallExpression") return undefined;
  const callee = unwrapExpression(node.callee);
  if (callee?.type !== "MemberExpression") return undefined;
  const prop = getMemberPropertyName(callee);
  if (prop === "safeParse" || prop === "safeParseAsync") {
    return { method: prop };
  }
  return undefined;
}

export const preferZodValidate: RuleModule = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Prefer Zod 4.6 `.validate()` / `.validateAsync()` for boolean-only checks, modern Zod 4 top-level string formats and 2-arg `z.record(key, val)`, and optionally disallow `z.compile()` on runtimes without `unsafe-eval` (e.g. Cloudflare Workers).",
    },
    messages: {
      useValidate:
        "Use `schema.{{replacement}}(value)` (Zod 4.6+) instead of `schema.{{method}}(value).success` for boolean-only checks — it narrows types without allocating `ZodIssue[]`.",
      legacyRecord:
        "Use two-argument `z.record(keySchema, valueSchema)` in Zod 4 instead of deprecated single-argument `z.record(valueSchema)`.",
      legacyStringFormat: "Use top-level `z.{{format}}()` in Zod 4 instead of deprecated `z.string().{{format}}()`.",
      legacyNativeEnum: "Use `z.enum(...)` in Zod 4 instead of deprecated `z.nativeEnum(...)`.",
      disallowCompile:
        "`z.compile()` uses `new Function()` (`unsafe-eval`), which throws `EvalError` in Cloudflare Workers and strict CSP environments. Use standard Zod 4 schemas with `.validate()` / `.parse()` instead.",
    },
    schema: [
      {
        type: "object",
        properties: {
          disallowCompile: { type: "boolean" },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const opts = (context.options?.[0] ?? {}) as { readonly disallowCompile?: boolean };
    const disallowCompile = opts.disallowCompile === true;
    const zodTracker = createModuleImportTracker(ZOD_MODULES);
    const zodRoots = new Set<string>();

    return {
      ImportDeclaration(node) {
        zodTracker.onImportDeclaration(node);
        for (const ns of zodTracker.namespaces) zodRoots.add(ns);
        for (const [local, imported] of zodTracker.named) {
          if (imported === "z" || imported === "default") zodRoots.add(local);
        }
      },
      VariableDeclarator(node) {
        zodTracker.onVariableDeclarator(node);
      },
      MemberExpression(node) {
        if (getMemberPropertyName(node) !== "success") return;
        let target = unwrapExpression(node.object);
        if (target?.type === "AwaitExpression") {
          target = unwrapExpression(target.argument);
        }
        if (target === undefined) return;
        const call = isSafeParseCall(target);
        if (call === undefined) return;
        const replacement = call.method === "safeParseAsync" ? "validateAsync" : "validate";
        context.report({
          node,
          messageId: "useValidate",
          data: { method: call.method, replacement },
        });
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);
        if (method === undefined) return;

        // `z.string().email()` / `.uuid()` / `.url()`
        if (LEGACY_STRING_FORMATS.has(method)) {
          const inner = unwrapExpression(callee.object);
          if (inner?.type === "CallExpression") {
            const innerCallee = unwrapExpression(inner.callee);
            if (innerCallee?.type === "MemberExpression" && getMemberPropertyName(innerCallee) === "string") {
              const rootName = getIdentifierName(unwrapExpression(innerCallee.object));
              if (rootName !== undefined && zodRoots.has(rootName)) {
                context.report({ node, messageId: "legacyStringFormat", data: { format: method } });
                return;
              }
            }
          }
        }

        const directRoot = getIdentifierName(unwrapExpression(callee.object));
        if (directRoot === undefined || !zodRoots.has(directRoot)) return;
        const args = node.arguments ?? [];

        if (method === "record" && args.length === 1) {
          context.report({ node, messageId: "legacyRecord" });
          return;
        }
        if (method === "nativeEnum") {
          context.report({ node, messageId: "legacyNativeEnum" });
          return;
        }
        if (disallowCompile && method === "compile") {
          context.report({ node, messageId: "disallowCompile" });
        }
      },
    };
  },
};
