import {
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  isAstNode,
  isStaticString,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const RAW_SQL_RECEIVERS = new Set(["sql", "Prisma", "knex", "kysely"]);
const QUERY_SINK_METHODS = new Set(["query", "execute", "exec", "prepare", "unsafe"]);
const PG_DRIVER_METHODS = new Set(["query", "queryTyped", "stream", "copyFrom", "copyTo"]);

const SQL_CLAUSE_PATTERNS: readonly RegExp[] = [
  /\bSELECT\b[\s\S]+\bFROM\b/,
  /\bselect\s+(?:\*|[\w."`]+(?:\s*,\s*[\w."`]+)*)\s+from\b/i,
  /\bINSERT\s+INTO\b/i,
  /\bUPDATE\s+[\w."`]+\s+SET\b/i,
  /\bDELETE\s+FROM\b/i,
  /\b(?:CREATE|DROP|ALTER|TRUNCATE)\s+(?:TABLE|INDEX|VIEW|SCHEMA|DATABASE)\b/i,
];

const LOOSE_SQL_VERB_IN_SINK = /\b(?:SELECT|INSERT|UPDATE|DELETE|WITH|CREATE|DROP|ALTER|TRUNCATE)\b/i;

function isDrizzleSource(source: string): boolean {
  return source === "drizzle-orm" || source.startsWith("drizzle-orm/");
}

const PG_DRIVER_SOURCES = new Set([
  "pg",
  "postgres",
  "drizzle-orm/postgres",
  "drizzle-orm/postgres-js",
  "drizzle-orm/node-postgres",
  "drizzle-orm/neon-http",
  "drizzle-orm/neon-serverless",
  "drizzle-orm/pglite",
]);

function isPgDriverSource(source: string): boolean {
  return PG_DRIVER_SOURCES.has(source) || source.startsWith("drizzle-orm/postgres/");
}

function isQuerySinkCall(call: AstNode): boolean {
  const callee = unwrapExpression(call.callee);
  if (callee?.type !== "MemberExpression") return false;
  const method = getMemberPropertyName(callee);
  return method !== undefined && QUERY_SINK_METHODS.has(method);
}

function looksLikeSqlTemplate(node: AstNode, insideSink: boolean): boolean {
  const combined = (node.quasis ?? []).map((q) => q.value.cooked ?? q.value.raw).join(" $EXPR ");
  if (insideSink && LOOSE_SQL_VERB_IN_SINK.test(combined)) {
    return true;
  }
  return SQL_CLAUSE_PATTERNS.some((pattern) => pattern.test(combined));
}

function isSqlTaggedExpression(node: AstNode | undefined, sqlTags: ReadonlySet<string>): boolean {
  const target = unwrapExpression(node);
  if (target?.type !== "TaggedTemplateExpression") return false;
  const tag = unwrapExpression((target as AstNode & { readonly tag?: AstNode | null }).tag);
  const name = getIdentifierName(tag);
  return name !== undefined && sqlTags.has(name);
}

function isRawExecuteArgument(firstArg: AstNode, sqlTags: ReadonlySet<string>): boolean {
  const target = unwrapExpression(firstArg);
  if (target === undefined || isSqlTaggedExpression(target, sqlTags)) return false;
  return (
    (target.type === "Literal" && typeof target.value === "string") ||
    target.type === "TemplateLiteral" ||
    target.type === "BinaryExpression"
  );
}

function isDynamicPgQueryArgument(firstArg: AstNode, sqlTags: ReadonlySet<string>): boolean {
  if (isStaticString(firstArg) || isSqlTaggedExpression(firstArg, sqlTags)) return false;
  const target = unwrapExpression(firstArg);
  if (target?.type === "TemplateLiteral" || target?.type === "BinaryExpression") return true;
  if (target?.type !== "ObjectExpression") return false;
  const textProp = getObjectProperty(target, "text");
  const textVal = isAstNode(textProp?.value) ? unwrapExpression(textProp.value) : undefined;
  return textVal?.type === "TemplateLiteral" || textVal?.type === "BinaryExpression";
}

export const noRawSqlSinks: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow dynamic arguments to sql.raw()/sql.identifier(), raw string tx.execute()/pg query calls, and untagged template interpolation in SQL queries.",
    },
    messages: {
      dynamicRawSql:
        "Do not pass a dynamic expression to raw SQL builders, which enables SQL injection; use a parameterized sql`...` tagged template or a static literal.",
      dynamicIdentifier:
        "`sql.identifier()` with a dynamic value turns runtime input into SQL syntax; map allowed choices to fixed column/table references.",
      rawExecute:
        "Passing a raw string to `.execute()` runs unparameterized SQL; pass an inline `sql\\`...\\`` tagged template instead.",
      dynamicDriverQuery:
        "Passing a dynamic query string to the Postgres driver enables SQL injection; pass a static query string and bind values via parameters.",
      interpolatedSql:
        "Do not interpolate runtime values into a raw SQL template string; use a parameterized sql`...` tagged template or bound query parameters.",
    },
    schema: [],
  },
  create(context) {
    const sqlTags = new Set<string>(["sql"]);
    const sqlRawAliases = new Set<string>();
    const sqlIdentifierAliases = new Set<string>();
    const sqlObjectAliases = new Set<string>(RAW_SQL_RECEIVERS);
    let usesDrizzle = false;
    let usesPgDriver = false;

    const isRawSqlCall = (call: AstNode): boolean => {
      const callee = unwrapExpression(call.callee);
      if (callee?.type === "Identifier") {
        const name = getIdentifierName(callee);
        return name !== undefined && sqlRawAliases.has(name);
      }
      if (callee?.type !== "MemberExpression") return false;
      const method = getMemberPropertyName(callee);
      if (method === "raw") {
        const obj = unwrapExpression(callee.object);
        const receiver = obj?.type === "MemberExpression" ? getMemberPropertyName(obj) : getIdentifierName(obj);
        return receiver !== undefined && sqlObjectAliases.has(receiver);
      }
      return method === "unsafe";
    };

    return {
      ImportDeclaration(node) {
        const source = getStringValue(node.source);
        if (source === undefined) return;
        if (isDrizzleSource(source)) usesDrizzle = true;
        if (isPgDriverSource(source)) usesPgDriver = true;
        if (!isDrizzleSource(source)) return;

        for (const spec of node.specifiers ?? []) {
          const local = getIdentifierName(spec.local);
          if (local === undefined) continue;
          if (spec.type === "ImportSpecifier") {
            const importedNode = (spec as AstNode & { readonly imported?: AstNode | null }).imported;
            const imported = getIdentifierName(importedNode) ?? getStringValue(importedNode);
            if (imported === "sql") {
              sqlTags.add(local);
              sqlObjectAliases.add(local);
            }
          }
        }
      },
      VariableDeclarator(node) {
        const init = unwrapExpression(node.init);
        if (init === undefined) return;

        // Track `const s = sql;`
        const initName = getIdentifierName(init);
        if (initName !== undefined && sqlObjectAliases.has(initName)) {
          const local = getIdentifierName(node.id);
          if (local !== undefined) {
            sqlObjectAliases.add(local);
            sqlTags.add(local);
          }
          // Track `const { raw, identifier } = sql;` (including string/computed keys)
          if (node.id?.type === "ObjectPattern") {
            for (const prop of node.id.properties ?? []) {
              if (prop.type !== "Property") continue;
              const keyName = getPropertyName(prop.key, Boolean(prop.computed));
              const alias = isAstNode(prop.value) ? getIdentifierName(prop.value) : undefined;
              if (alias === undefined) continue;
              if (keyName === "raw") sqlRawAliases.add(alias);
              if (keyName === "identifier") sqlIdentifierAliases.add(alias);
            }
          }
          return;
        }

        // Track `const r = sql.raw;` and `const idFn = sql.identifier;`
        if (init.type === "MemberExpression") {
          const prop = getMemberPropertyName(init);
          const obj = unwrapExpression(init.object);
          const objName = obj?.type === "MemberExpression" ? getMemberPropertyName(obj) : getIdentifierName(obj);
          const local = getIdentifierName(node.id);
          if (objName !== undefined && sqlObjectAliases.has(objName) && local !== undefined) {
            if (prop === "raw") sqlRawAliases.add(local);
            if (prop === "identifier") sqlIdentifierAliases.add(local);
          }
        }
      },
      CallExpression(node) {
        const args = node.arguments ?? [];
        const firstArg = args[0];
        if (firstArg === undefined) return;

        if (isRawSqlCall(node)) {
          if (!isStaticString(firstArg)) {
            context.report({ node, messageId: "dynamicRawSql" });
          }
          return;
        }

        const callee = unwrapExpression(node.callee);
        if (callee?.type === "Identifier") {
          const calleeName = getIdentifierName(callee);
          if (calleeName !== undefined && sqlIdentifierAliases.has(calleeName)) {
            if (!isStaticString(firstArg)) {
              context.report({ node, messageId: "dynamicIdentifier" });
            }
          }
          return;
        }
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);
        const calleeObj = unwrapExpression(callee.object);
        const objName =
          calleeObj?.type === "MemberExpression" ? getMemberPropertyName(calleeObj) : getIdentifierName(calleeObj);

        if (method === "identifier" && objName !== undefined && sqlObjectAliases.has(objName)) {
          if (!isStaticString(firstArg)) {
            context.report({ node, messageId: "dynamicIdentifier" });
          }
          return;
        }

        if (usesDrizzle && method === "execute" && isRawExecuteArgument(firstArg, sqlTags)) {
          context.report({ node, messageId: "rawExecute" });
          return;
        }

        if (
          usesPgDriver &&
          method !== undefined &&
          PG_DRIVER_METHODS.has(method) &&
          isDynamicPgQueryArgument(firstArg, sqlTags)
        ) {
          context.report({ node, messageId: "dynamicDriverQuery" });
        }
      },
      TemplateLiteral(node) {
        if ((node.expressions?.length ?? 0) === 0) return;
        const parent = node.parent;
        if (parent?.type === "TaggedTemplateExpression") return;

        if (parent?.type === "CallExpression" && parent.arguments?.[0] === node && isRawSqlCall(parent)) {
          return;
        }

        const insideSink =
          parent?.type === "CallExpression" && parent.arguments?.[0] === node && isQuerySinkCall(parent);

        if (looksLikeSqlTemplate(node, insideSink)) {
          context.report({ node, messageId: "interpolatedSql" });
        }
      },
    };
  },
};
