import {
  createModuleImportTracker,
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  importedName,
  unwrapExpression,
  type AstNode,
  type RuleModule,
  getStringValue,
} from "../ast.ts";
import { isOlderThan } from "../versions.ts";

// `astro/zod` re-exports `zod/v4`.
const ZOD_CLASSIC_MODULES = new Set(["zod", "zod/v4", "astro/zod"]);
const ZOD_MINI_MODULES = new Set(["zod/mini", "zod/v4-mini", "zod/v4/mini"]);
const HAS_COMPILE = new Set([...ZOD_CLASSIC_MODULES, ...ZOD_MINI_MODULES, "zod/v4/core"]);
const COMPILE = /^compile(?:Fn)?$/;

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
        "Prefer Zod 4.6 `.validate()` / `.validateAsync()` (or standalone `z.validate(schema, value)` / `z.validateAsync(schema, value)` for `zod/mini`) for boolean-only checks, and optionally disallow `z.compile()`, `compileFn()` and `zod/compile` where code built from strings is refused or runs slowly (Cloudflare Workers, strict CSP, `bun compile`).",
    },
    messages: {
      useValidate:
        "Use `schema.{{replacement}}(value)` (Zod 4.6+) instead of `schema.{{method}}(value).success` for boolean-only checks — it narrows types without allocating `ZodIssue[]`.",
      useValidateMini:
        "Use `z.{{replacement}}(schema, value)` (Zod 4.6+ Mini) instead of `{{method}}(...).success` for boolean-only checks — Zod Mini schemas do not expose instance `.{{replacement}}()` methods.",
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
      for (const ns of miniTracker.namespaces) {
        miniRoots.add(ns);
      }
      for (const [local, imported] of miniTracker.named) {
        if (imported === "z" || imported === "default") {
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
        if (isOlderThan(context.filename, "zod", [4, 6])) return;
        const replacement = call.method === "safeParseAsync" ? "validateAsync" : "validate";
        const useMini = call.isMiniStandalone || (hasMiniZod && !hasClassicZod);
        context.report({
          node,
          messageId: useMini ? "useValidateMini" : "useValidate",
          data: { method: call.method, replacement },
        });
      },
      ImportSpecifier(node) {
        const { parent } = node;
        if (!disallowCompile || !HAS_COMPILE.has(getStringValue(parent?.source) ?? "")) return;
        if (node.importKind === "type" || parent?.importKind === "type") return;
        if (COMPILE.test(getPropertyName(node.imported) ?? "")) context.report({ node, messageId: "disallowCompile" });
      },
      CallExpression(node) {
        if (!disallowCompile) return;
        const callee = unwrapExpression(node.callee);
        // The import of `compile` by its own name has its report already.
        if (callee?.type === "Identifier" && findVariable(callee, context)?.defs?.[0]?.node?.type === "ImportSpecifier")
          return;
        // `z.compile`, `z.core.compileFn`, and `compile` after `const { compile } = require("zod")`.
        const { from = "", name = "" } = importedName(callee, context) ?? importedName(callee?.object, context) ?? {};
        const called = getMemberPropertyName(callee) ?? name;
        if (HAS_COMPILE.has(from) && COMPILE.test(called)) context.report({ node, messageId: "disallowCompile" });
      },
    };
  },
};
