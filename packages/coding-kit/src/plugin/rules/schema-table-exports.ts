import {
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const DEFAULT_BUILDERS = [
  "pgTable",
  "pgEnum",
  "pgSchema",
  "pgRole",
  "pgView",
  "pgMaterializedView",
  "pgSequence",
  "pgPolicy",
  "sqliteTable",
  "sqliteView",
  "mysqlTable",
  "mysqlView",
  "relations",
  "defineRelations",
  "customType",
];

const SCHEMA_BUILDER_METHODS = new Set(["table", "enum", "view", "materializedView", "sequence"]);
const CHAINED_SCHEMA_MODIFIERS = new Set(["existing", "withRLS"]);

interface SchemaTableExportsOptions {
  readonly helperFiles?: readonly string[];
  readonly builders?: readonly string[];
}

function getBasename(filename: string): string {
  const normalized = filename.replaceAll("\\", "/");
  const idx = normalized.lastIndexOf("/");
  return idx === -1 ? normalized : normalized.slice(idx + 1);
}

function isDrizzleCoreSource(source: string): boolean {
  return (
    source === "drizzle-orm" ||
    source === "drizzle-orm/pg-core" ||
    source === "drizzle-orm/sqlite-core" ||
    source === "drizzle-orm/mysql-core"
  );
}

function unwrapSchemaCall(rawNode: AstNode | null | undefined): AstNode | undefined {
  let node = unwrapExpression(rawNode);
  while (node?.type === "CallExpression") {
    const callee = unwrapExpression(node.callee);
    if (callee?.type === "MemberExpression") {
      const prop = getMemberPropertyName(callee);
      if (prop !== undefined && CHAINED_SCHEMA_MODIFIERS.has(prop)) {
        node = unwrapExpression(callee.object);
        continue;
      }
    }
    break;
  }
  return node;
}

function isAllowedSchemaInit(
  init: AstNode | null | undefined,
  importedBuilders: ReadonlySet<string>,
  schemaVars: ReadonlySet<string>,
): boolean {
  const call = unwrapSchemaCall(init);
  if (call?.type !== "CallExpression") return false;
  const callee = unwrapExpression(call.callee);
  const direct = getIdentifierName(callee);
  if (direct !== undefined && importedBuilders.has(direct)) return true;
  if (callee?.type === "MemberExpression") {
    const obj = getIdentifierName(unwrapExpression(callee.object));
    const prop = getMemberPropertyName(callee);
    if (obj !== undefined && schemaVars.has(obj) && prop !== undefined && SCHEMA_BUILDER_METHODS.has(prop)) {
      return true;
    }
    if (obj !== undefined && importedBuilders.has(obj) && prop !== undefined && CHAINED_SCHEMA_MODIFIERS.has(prop)) {
      return true;
    }
  }
  return false;
}

export const schemaTableExports: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Restrict Drizzle database schema files to exporting table/enum/schema/view/relation definitions and types so query helpers never leak through schema imports.",
    },
    messages: {
      nonTableExport:
        "Schema files may only export Drizzle table, enum, schema, view, or relation definitions and TypeScript types. Move runtime helpers or queries into a service/repository module.",
      defaultExport: "Avoid default exports in database schema files; use named exports for Drizzle definitions.",
    },
    schema: [
      {
        type: "object",
        properties: {
          helperFiles: { type: "array", items: { type: "string" } },
          builders: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as SchemaTableExportsOptions;
    const helperFiles = new Set<string>(options.helperFiles ?? ["columns.ts"]);
    const baseName = getBasename(context.filename ?? "");
    if (helperFiles.has(baseName)) {
      return {};
    }

    const allowedBuilderNames = new Set<string>(options.builders ?? DEFAULT_BUILDERS);
    const importedBuilders = new Set<string>();
    const schemaVars = new Set<string>();

    return {
      ImportDeclaration(node) {
        const source = getStringValue(node.source);
        if (source === undefined || !isDrizzleCoreSource(source)) return;
        for (const spec of node.specifiers ?? []) {
          if (spec.type !== "ImportSpecifier") continue;
          const imported = getPropertyName(spec.imported);
          const local = getIdentifierName(spec.local);
          if (imported !== undefined && local !== undefined && allowedBuilderNames.has(imported)) {
            importedBuilders.add(local);
          }
        }
      },
      VariableDeclarator(node) {
        const call = unwrapSchemaCall(node.init);
        if (call?.type !== "CallExpression") return;
        const calleeName = getIdentifierName(unwrapExpression(call.callee));
        const localName = getIdentifierName(node.id);
        if (calleeName !== undefined && importedBuilders.has(calleeName) && localName !== undefined) {
          if (calleeName === "pgSchema") {
            schemaVars.add(localName);
          }
        }
      },
      ExportDefaultDeclaration(node) {
        context.report({ node, messageId: "defaultExport" });
      },
      ExportAllDeclaration(node) {
        if ((node as AstNode & { readonly exportKind?: string }).exportKind === "type") return;
        const source = getStringValue(node.source);
        if (source === undefined || !source.startsWith("./") || helperFiles.has(getBasename(source))) {
          context.report({ node, messageId: "nonTableExport" });
        }
      },
      ExportNamedDeclaration(node) {
        if ((node as AstNode & { readonly exportKind?: string }).exportKind === "type") return;
        const decl = node.declaration;
        if (decl !== null && decl !== undefined) {
          if (decl.type === "TSTypeAliasDeclaration" || decl.type === "TSInterfaceDeclaration") return;
          if (decl.type === "VariableDeclaration") {
            if ((decl as AstNode & { readonly declare?: boolean }).declare === true) return;
            for (const d of decl.declarations ?? []) {
              if (!isAllowedSchemaInit(d.init, importedBuilders, schemaVars)) {
                context.report({ node: d, messageId: "nonTableExport" });
              }
            }
            return;
          }
          context.report({ node: decl, messageId: "nonTableExport" });
          return;
        }

        const source = getStringValue(node.source);
        if (source === undefined || !source.startsWith("./") || helperFiles.has(getBasename(source))) {
          context.report({ node, messageId: "nonTableExport" });
        }
      },
    };
  },
};
