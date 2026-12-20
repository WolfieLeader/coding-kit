import {
  createModuleImportTracker,
  getIdentifierName,
  getMemberPropertyName,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

// `astro/zod` re-exports `zod/v4`.
const ZOD_CLASSIC_MODULES = new Set(["zod", "zod/v4", "astro/zod"]);
const ZOD_MINI_MODULES = new Set(["zod/mini", "zod/v4-mini"]);
const LEGACY_STRING_FORMATS = new Set(["email", "uuid", "url", "cuid", "cuid2", "ulid", "ip", "ipv4", "ipv6", "cidr"]);

function isSafeParseCall(
  node: AstNode,
  miniRoots: ReadonlySet<string>,
  miniSafeParseFns: ReadonlyMap<string, "safeParse" | "safeParseAsync">,
): { readonly method: "safeParse" | "safeParseAsync"; readonly isMiniStandalone: boolean } | undefined {
  if (node.type !== "CallExpression") return undefined;
  const callee = unwrapExpression(node.callee);
  if (callee?.type === "MemberExpression") {
    const prop = getMemberPropertyName(callee);
    if (prop === "safeParse" || prop === "safeParseAsync") {
      const rootName = getIdentifierName(unwrapExpression(callee.object));
      const isMiniStandalone = rootName !== undefined && miniRoots.has(rootName);
      return { method: prop, isMiniStandalone };
    }
    return undefined;
  }
  const directName = getIdentifierName(callee);
  if (directName !== undefined) {
    const imported = miniSafeParseFns.get(directName);
    if (imported !== undefined) {
      return { method: imported, isMiniStandalone: true };
    }
  }
  return undefined;
}

export const preferZodValidate: RuleModule = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Prefer Zod 4.6 `.validate()` / `.validateAsync()` (or standalone `z.validate(schema, value)` / `z.validateAsync(schema, value)` for `zod/mini`) for boolean-only checks, modern Zod 4 top-level string formats and 2-arg `z.record(key, val)`, and optionally disallow `z.compile()` and `zod/compile` where code built from strings is refused or runs slowly (Cloudflare Workers, strict CSP, `bun compile`).",
    },
    messages: {
      useValidate:
        "Use `schema.{{replacement}}(value)` (Zod 4.6+) instead of `schema.{{method}}(value).success` for boolean-only checks — it narrows types without allocating `ZodIssue[]`.",
      useValidateMini:
        "Use `z.{{replacement}}(schema, value)` (Zod 4.6+ Mini) instead of `{{method}}(...).success` for boolean-only checks — Zod Mini schemas do not expose instance `.{{replacement}}()` methods.",
      legacyRecord:
        "Use two-argument `z.record(keySchema, valueSchema)` in Zod 4 instead of deprecated single-argument `z.record(valueSchema)`.",
      legacyStringFormat: "Use top-level `z.{{format}}()` in Zod 4 instead of deprecated `z.string().{{format}}()`.",
      legacyNativeEnum: "Use `z.enum(...)` in Zod 4 instead of deprecated `z.nativeEnum(...)`.",
      disallowCompile:
        "`z.compile()` and `zod/compile` build parsers with `new Function()`. Cloudflare Workers and a strict CSP refuse it, and zod then hands back the schema on its runtime parser, so the call buys nothing (with `strict: true` it throws `ZodCompileUnsupportedError`). A `bun compile` executable interprets the generated code instead of compiling it ahead of time. Use zod's default `.parse()` / `.validate()`, or parsers prebuilt by `coding-kit zod-prebuild`, which build no code at run time.",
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
    const classicTracker = createModuleImportTracker(ZOD_CLASSIC_MODULES);
    const miniTracker = createModuleImportTracker(ZOD_MINI_MODULES);
    const zodRoots = new Set<string>();
    const miniRoots = new Set<string>();
    const miniSafeParseFns = new Map<string, "safeParse" | "safeParseAsync">();
    let hasClassicZod = false;
    let hasMiniZod = false;

    const syncTrackers = (): void => {
      if (classicTracker.namespaces.size > 0 || classicTracker.named.size > 0) {
        hasClassicZod = true;
      }
      if (miniTracker.namespaces.size > 0 || miniTracker.named.size > 0) {
        hasMiniZod = true;
      }
      for (const ns of classicTracker.namespaces) zodRoots.add(ns);
      for (const [local, imported] of classicTracker.named) {
        if (imported === "z" || imported === "default") zodRoots.add(local);
      }
      for (const ns of miniTracker.namespaces) {
        zodRoots.add(ns);
        miniRoots.add(ns);
      }
      for (const [local, imported] of miniTracker.named) {
        if (imported === "z" || imported === "default") {
          zodRoots.add(local);
          miniRoots.add(local);
        } else if (imported === "safeParse" || imported === "safeParseAsync") {
          miniSafeParseFns.set(local, imported);
        }
      }
    };

    return {
      ImportDeclaration(node) {
        if (disallowCompile && node.source?.value === "zod/compile") {
          context.report({ node, messageId: "disallowCompile" });
        }
        classicTracker.onImportDeclaration(node);
        miniTracker.onImportDeclaration(node);
        syncTrackers();
      },
      VariableDeclarator(node) {
        classicTracker.onVariableDeclarator(node);
        miniTracker.onVariableDeclarator(node);
        syncTrackers();
      },
      MemberExpression(node) {
        if (!hasClassicZod && !hasMiniZod) return;
        if (getMemberPropertyName(node) !== "success") return;
        let target = unwrapExpression(node.object);
        if (target?.type === "AwaitExpression") {
          target = unwrapExpression(target.argument);
        }
        if (target === undefined) return;
        const call = isSafeParseCall(target, miniRoots, miniSafeParseFns);
        if (call === undefined) return;
        const replacement = call.method === "safeParseAsync" ? "validateAsync" : "validate";
        const useMini = call.isMiniStandalone || (hasMiniZod && !hasClassicZod);
        context.report({
          node,
          messageId: useMini ? "useValidateMini" : "useValidate",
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
