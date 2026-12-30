import {
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAstNode,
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
const TYPE_DECLARATIONS = new Set(["TSInterfaceDeclaration", "TSTypeAliasDeclaration"]);

/** Where a query or a service lives. Any other file beside a schema file counts as one more part of the schema. */
const HOLDS_CODE =
  /(?:^|[._-])(?:actions?|client|dal|db|functions?|handlers?|helpers?|mutations?|quer(?:y|ies)|repos?|repositor(?:y|ies)|routes?|services?|utils?)$/i;
/** `getUserById` and `createUser` do something. `users` and `usersRelations` are parts of a schema. */
const NAMES_FUNCTION = /^(?:create|delete|ensure|fetch|find|get|insert|remove|upsert)[A-Z]/;

interface SchemaTableExportsOptions {
  readonly helperFiles?: readonly string[];
  readonly builders?: readonly string[];
}

function getBasename(filename: string): string {
  const normalized = filename.replaceAll("\\", "/");
  const idx = normalized.lastIndexOf("/");
  return idx === -1 ? normalized : normalized.slice(idx + 1);
}

/** Whether `./queries.ts`, `./user-service` or `./helpers/index.ts` says in its path that it holds code. */
function holdsCode(source: string): boolean {
  const parts = source.split("/").map((part) => part.replace(/\.[cm]?[jt]sx?$/, ""));
  return parts.some((part) => HOLDS_CODE.test(part.replaceAll(/(?<=[a-z])(?=[A-Z])/g, "-")));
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

/** `auth`, `table` and `"users", {}` for `auth.table("users", {}).existing()`. The root of `t.pgTable(…)` is `t.pgTable`. */
function readChain(init: AstNode | null | undefined, importedBuilders: ReadonlySet<string>): Chain {
  const methods: string[] = [];
  let given: readonly AstNode[] = [];
  let node = unwrapExpression(init);
  while (node?.type === "CallExpression" || node?.type === "MemberExpression") {
    if (node.type === "MemberExpression") methods.unshift(getMemberPropertyName(node) ?? "");
    else given = node.arguments ?? [];
    node = unwrapExpression(node.type === "MemberExpression" ? node.object : node.callee);
  }
  const root = getIdentifierName(node) ?? "";
  const member = `${root}.${methods[0] ?? ""}`;
  return importedBuilders.has(member) ? { root: member, methods: methods.slice(1), given } : { root, methods, given };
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
  const { root, methods, given } = readChain(init, importedBuilders);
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
    /** The names in `export { teams }`, which can stand above what they name. */
    const listedNames: AstNode[] = [];

    /** Another file of the schema, beside this one. */
    const isSchemaPart = (source: string): boolean =>
      source.startsWith("./") && !helperFiles.has(getBasename(source)) && !holdsCode(source);
    const exportsFunction = ({ exportKind, local }: AstNode): boolean =>
      exportKind !== "type" && NAMES_FUNCTION.test(getPropertyName(local) ?? "");

    const isAllowed = (init: AstNode | null | undefined): boolean =>
      isAllowedSchemaInit(init, importedBuilders, schemaVars, importedNames);

    return {
      ImportDeclaration(node) {
        for (const { type, local } of node.specifiers ?? []) {
          if (type !== "ImportNamespaceSpecifier") importedNames.add(getIdentifierName(local) ?? "");
        }
        const source = getStringValue(node.source);
        if (source === undefined || !isDrizzleCoreSource(source)) return;
        const addBuilder = (imported: string, local: string): void => {
          if (!allowedBuilderNames.has(imported)) return;
          importedBuilders.add(local);
          if (SCHEMA_MAKERS.includes(imported)) schemaMakers.add(local);
          if (TABLE_CREATORS.includes(imported)) tableCreators.add(local);
        };
        for (const spec of node.specifiers ?? []) {
          const local = getIdentifierName(spec.local) ?? "";
          if (spec.type === "ImportSpecifier") addBuilder(getPropertyName(spec.imported) ?? "", local);
          // `import * as t` has every builder: `t.pgTable`.
          if (spec.type === "ImportNamespaceSpecifier") {
            for (const name of allowedBuilderNames) addBuilder(name, `${local}.${name}`);
          }
        }
      },
      VariableDeclarator(node) {
        const name = getIdentifierName(node.id);
        if (name === undefined) return;
        const { root } = readChain(node.init, importedBuilders);
        if (schemaMakers.has(root)) schemaVars.add(name);
        if (tableCreators.has(root)) importedBuilders.add(name);
      },
      ExportDefaultDeclaration(node) {
        context.report({ node, messageId: "defaultExport" });
      },
      ExportAllDeclaration(node) {
        if (node.exportKind === "type") return;
        const source = getStringValue(node.source);
        if (source === undefined || !isSchemaPart(source)) context.report({ node, messageId: "nonTableExport" });
      },
      ExportNamedDeclaration(node) {
        if (node.exportKind === "type") return;
        const decl = node.declaration;
        if (decl !== null && decl !== undefined) {
          if (TYPE_DECLARATIONS.has(decl.type)) return;
          if (decl.type === "VariableDeclaration") {
            if ((decl as AstNode & { readonly declare?: boolean }).declare === true) return;
            for (const d of decl.declarations ?? []) {
              if (!isAllowed(d.init)) {
                context.report({ node: d, messageId: "nonTableExport" });
              }
            }
            return;
          }
          context.report({ node: decl, messageId: "nonTableExport" });
          return;
        }

        const source = getStringValue(node.source);
        if (source === undefined) {
          listedNames.push(...(node.specifiers ?? []).filter(({ exportKind }) => exportKind !== "type"));
        } else if (!isSchemaPart(source) || (node.specifiers ?? []).some(exportsFunction)) {
          context.report({ node, messageId: "nonTableExport" });
        }
      },
      "Program:exit"() {
        for (const listed of listedNames) {
          const defined = isAstNode(listed.local) ? findVariable(listed.local, context)?.defs?.[0]?.node : undefined;
          const isType = TYPE_DECLARATIONS.has(defined?.type ?? "");
          if (!isType && (defined?.type !== "VariableDeclarator" || !isAllowed(defined.init))) {
            context.report({ node: listed, messageId: "nonTableExport" });
          }
        }
      },
    };
  },
};
