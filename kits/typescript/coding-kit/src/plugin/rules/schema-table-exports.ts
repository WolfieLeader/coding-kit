import {
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

/** `const auth = pgSchema("auth")` makes tables: `auth.table("users", {})`. */
const SCHEMA_MAKERS = ["pgSchema", "mysqlSchema"];
/** `const createTable = pgTableCreator(…)` makes them too: `createTable("users", {})`. */
const TABLE_CREATORS = ["pgTableCreator", "mysqlTableCreator", "sqliteTableCreator"];
const DEFAULT_BUILDERS = [
  ...SCHEMA_MAKERS,
  ...TABLE_CREATORS,
  "pgTable",
  "pgEnum",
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
  "defineRelationsPart",
  "customType",
];

const SCHEMA_BUILDER_METHODS = new Set(["table", "enum", "view", "materializedView", "sequence"]);
/** What a table, a view and a policy still have to say about themselves: `pgView("active").with({ … }).as(…)`. */
const CHAINED_SCHEMA_MODIFIERS = new Set([
  "algorithm",
  "as",
  "enableRLS",
  "existing",
  "link",
  "sqlSecurity",
  "tablespace",
  "using",
  "with",
  "withCheckOption",
  "withNoData",
  "withRLS",
]);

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

interface Chain {
  readonly root: string;
  readonly methods: readonly string[];
  /** What the first call gets. */
  readonly given: readonly AstNode[];
}

/** `auth`, `table` and `"users", {}` for `auth.table("users", {}).existing()`. */
function readChain(init: AstNode | null | undefined): Chain {
  const methods: string[] = [];
  let given: readonly AstNode[] = [];
  let node = unwrapExpression(init);
  while (node?.type === "CallExpression" || node?.type === "MemberExpression") {
    if (node.type === "MemberExpression") methods.unshift(getMemberPropertyName(node) ?? "");
    else given = node.arguments ?? [];
    node = unwrapExpression(node.type === "MemberExpression" ? node.object : node.callee);
  }
  return { root: getIdentifierName(node) ?? "", methods, given };
}

/** `"audit", { … }` for a table, and at least a name for a view or a sequence: `z.enum([…])` has none. */
function isDefinition(method: string, [name, parts]: readonly AstNode[]): boolean {
  return getStringValue(name) !== undefined && (parts !== undefined || (method !== "table" && method !== "enum"));
}

/**
 * `pgTable(…)`, `pgTable.withRLS(…)`, `pgView(…).as(…)` and `auth.table(…)` of `const auth = pgSchema("auth")`. An
 * `auth` from another file counts when the code defines something with it: nothing here shows what made it.
 */
function isAllowedSchemaInit(
  init: AstNode | null | undefined,
  importedBuilders: ReadonlySet<string>,
  schemaVars: ReadonlySet<string>,
  importedNames: ReadonlySet<string>,
): boolean {
  if (unwrapExpression(init)?.type !== "CallExpression") return false;
  const { root, methods, given } = readChain(init);
  const [first = "", ...rest] = methods;
  if (importedBuilders.has(root)) return methods.every((method) => CHAINED_SCHEMA_MODIFIERS.has(method));
  return (
    (schemaVars.has(root) || (importedNames.has(root) && isDefinition(first, given))) &&
    SCHEMA_BUILDER_METHODS.has(first) &&
    rest.every((method) => CHAINED_SCHEMA_MODIFIERS.has(method))
  );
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
    const baseName = getBasename(context.filename);
    if (helperFiles.has(baseName)) {
      return {};
    }

    const allowedBuilderNames = new Set<string>(options.builders ?? DEFAULT_BUILDERS);
    const importedBuilders = new Set<string>();
    /** The local names of `pgTableCreator` and `pgSchema`, and of what `pgSchema` made. */
    const tableCreators = new Set<string>();
    const schemaMakers = new Set<string>();
    const schemaVars = new Set<string>();
    /** `appSchema` from `import { appSchema } from "./schema.ts"`. */
    const importedNames = new Set<string>();

    return {
      ImportDeclaration(node) {
        for (const { type, local } of node.specifiers ?? []) {
          if (type !== "ImportNamespaceSpecifier") importedNames.add(getIdentifierName(local) ?? "");
        }
        const source = getStringValue(node.source);
        if (source === undefined || !isDrizzleCoreSource(source)) return;
        for (const spec of node.specifiers ?? []) {
          if (spec.type !== "ImportSpecifier") continue;
          const imported = getPropertyName(spec.imported);
          const local = getIdentifierName(spec.local);
          if (imported !== undefined && local !== undefined && allowedBuilderNames.has(imported)) {
            importedBuilders.add(local);
            if (SCHEMA_MAKERS.includes(imported)) schemaMakers.add(local);
            if (TABLE_CREATORS.includes(imported)) tableCreators.add(local);
          }
        }
      },
      VariableDeclarator(node) {
        const name = getIdentifierName(node.id);
        if (name === undefined) return;
        const { root } = readChain(node.init);
        if (schemaMakers.has(root)) schemaVars.add(name);
        if (tableCreators.has(root)) importedBuilders.add(name);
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
              if (!isAllowedSchemaInit(d.init, importedBuilders, schemaVars, importedNames)) {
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
