import {
  createModuleImportTracker,
  getIdentifierName,
  getMemberPropertyName,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const ZOD_MODULES = new Set(["zod", "zod/v4", "zod/mini", "zod/v4-mini", "astro/zod"]);

const VALUE_PRODUCING_METHODS = new Set([
  "parse",
  "parseAsync",
  "safeParse",
  "safeParseAsync",
  "validate",
  "validateAsync",
  "decode",
  "decodeAsync",
  "encode",
  "encodeAsync",
  "safeDecode",
  "safeDecodeAsync",
  "safeEncode",
  "safeEncodeAsync",
  "toJSONSchema",
  // A function that checks its arguments, and an error in another form.
  "implement",
  "implementAsync",
  "flattenError",
  "formatError",
  "prettifyError",
  "treeifyError",
]);

interface ZodSchemaNameOptions {
  readonly prefix?: string;
}

function isZodSchemaExpression(raw: AstNode | null | undefined, zodRoots: ReadonlySet<string>, depth = 0): boolean {
  if (depth > 10) return false;
  const node = unwrapExpression(raw);
  if (node?.type !== "CallExpression") return false;
  const callee = unwrapExpression(node.callee);
  if (callee?.type !== "MemberExpression") return false;
  const method = getMemberPropertyName(callee);
  if (method === undefined || VALUE_PRODUCING_METHODS.has(method)) return false;

  const obj = unwrapExpression(callee.object);
  if (obj === undefined) return false;
  const rootName = getIdentifierName(obj);
  if (rootName !== undefined && zodRoots.has(rootName)) {
    return method !== "config" && method !== "registry" && method !== "globalRegistry";
  }
  return isZodSchemaExpression(obj, zodRoots, depth + 1);
}

export const zodSchemaName: RuleModule = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Enforce consistent prefix naming (default `zPascalCase`, e.g. `zUser`) on Zod schema variables to distinguish schemas from inferred types and runtime values.",
    },
    messages: {
      invalidName:
        "Zod schema variable `{{name}}` should use `{{prefix}}PascalCase` naming (e.g., `{{prefix}}User`) to distinguish runtime schemas from types and parsed values.",
    },
    schema: [
      {
        type: "object",
        properties: {
          prefix: { type: "string", minLength: 1 },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as ZodSchemaNameOptions;
    const prefix = options.prefix ?? "z";
    const isValidSchemaName = (name: string): boolean => {
      if (!name.startsWith(prefix) || name.length <= prefix.length) return false;
      const firstAfter = name[prefix.length];
      return firstAfter !== undefined && firstAfter >= "A" && firstAfter <= "Z";
    };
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
        if (zodRoots.size === 0) return;
        const name = getIdentifierName(node.id);
        if (name === undefined || isValidSchemaName(name)) return;
        if (isZodSchemaExpression(node.init, zodRoots)) {
          context.report({
            node: node.id ?? node,
            messageId: "invalidName",
            data: { name, prefix },
          });
        }
      },
    };
  },
};
