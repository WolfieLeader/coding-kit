import {
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  isAstNode,
  isStaticString,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const RAW_SQL_RECEIVERS = new Set(["sql", "Prisma", "knex", "kysely"]);
const QUERY_SINK_METHODS = new Set(["query", "execute", "exec", "prepare", "unsafe"]);
const PG_DRIVER_METHODS = new Set(["query", "queryTyped", "stream", "copyFrom", "copyTo"]);

const SQL_STATEMENT_START_PATTERNS: readonly RegExp[] = [
  /^SELECT\b[\s\S]+\bFROM\b/,
  /^select\s+(?:\*|[\w."`]+(?:\s*,\s*[\w."`]+)*)\s+from\b/i,
  /^(?:INSERT|REPLACE|MERGE)\s+INTO\b/i,
  /^UPDATE\s+[\w."`]+\s+SET\b/i,
  /^DELETE\s+FROM\b/i,
  /^(?:CREATE|DROP|ALTER|TRUNCATE)\s+(?:TABLE|INDEX|VIEW|SCHEMA|DATABASE)\b/i,
  /^WITH\b[\s\S]+\b(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b/i,
];

const TEST_TITLE_CALLERS = new Set(["test", "it", "describe"]);
const TEST_TITLE_MODIFIERS = new Set([
  "skip",
  "only",
  "todo",
  "concurrent",
  "sequential",
  "each",
  "for",
  "runIf",
  "skipIf",
  "fails",
  "effect",
  "scoped",
  "live",
  "scopedLive",
]);

function stripLeadingSqlPrefix(raw: string): string {
  let rest = raw.trimStart();
  for (let i = 0; i < 12; i += 1) {
    if (rest.startsWith("--")) {
      const nl = rest.indexOf("\n");
      if (nl === -1) return "";
      rest = rest.slice(nl + 1).trimStart();
      continue;
    }
    if (rest.startsWith("/*")) {
      const end = rest.indexOf("*/", 2);
      if (end === -1) return "";
      rest = rest.slice(end + 2).trimStart();
      continue;
    }
    if (rest.startsWith("(")) {
      rest = rest.slice(1).trimStart();
      continue;
    }
    const explainMatch = /^EXPLAIN(?:\s+(?:ANALYZE|\([^)]*\)))*\s+/i.exec(rest);
    if (explainMatch !== null) {
      rest = rest.slice(explainMatch[0].length).trimStart();
      continue;
    }
    const txPrefix = /^(?:BEGIN(?:\s+TRANSACTION)?\s*|SET\s+(?:LOCAL\s+)?[\w.]+\s*=[^;]+|RESET\s+[\w.]+\s*);\s*/i.exec(
      rest,
    );
    if (txPrefix !== null) {
      rest = rest.slice(txPrefix[0].length).trimStart();
      continue;
    }
    break;
  }
  return rest;
}

function isNonSqlMessageContext(node: AstNode): boolean {
  const parent = node.parent;
  if (parent === null || parent === undefined) return false;
  if (parent.type === "NewExpression") {
    const ctor = getIdentifierName(unwrapExpression(parent.callee));
    if (ctor !== undefined && ctor.endsWith("Error")) return true;
  }
  if (parent.type === "CallExpression") {
    const callee = unwrapExpression(parent.callee);
    if (callee?.type === "Identifier") {
      const name = getIdentifierName(callee);
      if (parent.arguments?.[0] === node && name !== undefined && TEST_TITLE_CALLERS.has(name)) {
        return true;
      }
      if (parent.arguments?.[1] === node && name === "expect") {
        return true;
      }
      return false;
    }
    if (callee?.type === "MemberExpression") {
      const rootName = getIdentifierName(unwrapExpression(callee.object));
      const propName = getMemberPropertyName(callee);
      if (
        parent.arguments?.[0] === node &&
        rootName !== undefined &&
        TEST_TITLE_CALLERS.has(rootName) &&
        propName !== undefined &&
        TEST_TITLE_MODIFIERS.has(propName)
      ) {
        return true;
      }
      if (parent.arguments?.[1] === node && rootName === "expect" && propName === "soft") {
        return true;
      }
    }
  }
  return false;
}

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

function collectDynamicStringText(
  node: AstNode | null | undefined,
  context: RuleContext,
  depth = 0,
): { readonly text: string; readonly hasDynamic: boolean } {
  if (depth > 6) return { text: "", hasDynamic: true };
  const target = resolveConstExpr(node, context);
  if (target === undefined) return { text: "", hasDynamic: false };

  const literal = getStringValue(target);
  if (literal !== undefined) return { text: literal, hasDynamic: false };

  if (target.type === "TemplateLiteral") {
    const quasis = target.quasis ?? [];
    const exprs = target.expressions ?? [];
    let text = "";
    let hasDynamic = false;
    for (let i = 0; i < quasis.length; i += 1) {
      text += quasis[i]?.value.cooked ?? quasis[i]?.value.raw ?? "";
      if (i < exprs.length) {
        const sub = collectDynamicStringText(exprs[i], context, depth + 1);
        if (sub.hasDynamic) {
          hasDynamic = true;
          text += " $EXPR ";
        } else {
          text += sub.text;
        }
      }
    }
    return { text, hasDynamic };
  }

  if (target.type === "BinaryExpression" && target.operator === "+") {
    const left = collectDynamicStringText(target.left, context, depth + 1);
    const right = collectDynamicStringText(target.right, context, depth + 1);
    return {
      text: `${left.text}${right.text}`,
      hasDynamic: left.hasDynamic || right.hasDynamic,
    };
  }

  if (target.type === "CallExpression") {
    const callee = unwrapExpression(target.callee);
    if (callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "concat") {
      const base = collectDynamicStringText(callee.object, context, depth + 1);
      let text = base.text;
      let hasDynamic = base.hasDynamic;
      for (const arg of target.arguments ?? []) {
        const sub = collectDynamicStringText(arg, context, depth + 1);
        text += sub.text;
        hasDynamic = hasDynamic || sub.hasDynamic;
      }
      return { text, hasDynamic };
    }
  }

  return { text: " $EXPR ", hasDynamic: true };
}

function looksLikeSqlText(text: string, insideSink: boolean): boolean {
  if (insideSink && LOOSE_SQL_VERB_IN_SINK.test(text)) {
    return true;
  }
  const trimmed = stripLeadingSqlPrefix(text);
  return SQL_STATEMENT_START_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function looksLikeSqlTemplate(node: AstNode, insideSink: boolean, context: RuleContext): boolean {
  const { text, hasDynamic } = collectDynamicStringText(node, context);
  if (!hasDynamic) return false;
  return looksLikeSqlText(text, insideSink);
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
    const querySinkAliases = new Set<string>();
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

        // Track `const r = sql.raw;`, `const idFn = sql.identifier;`, and `const exec = db.execute;`
        if (init.type === "MemberExpression") {
          const prop = getMemberPropertyName(init);
          const obj = unwrapExpression(init.object);
          const objName = obj?.type === "MemberExpression" ? getMemberPropertyName(obj) : getIdentifierName(obj);
          const local = getIdentifierName(node.id);
          if (local !== undefined) {
            if (objName !== undefined && sqlObjectAliases.has(objName)) {
              if (prop === "raw") sqlRawAliases.add(local);
              if (prop === "identifier") sqlIdentifierAliases.add(local);
            } else if (prop !== undefined && QUERY_SINK_METHODS.has(prop)) {
              querySinkAliases.add(local);
            }
          }
        }
      },
      CallExpression(node) {
        const firstArg = node.arguments?.[0];
        if (firstArg === undefined) return;

        if (isRawSqlCall(node)) {
          if (!isStaticString(firstArg)) {
            context.report({ node, messageId: "dynamicRawSql" });
          }
          return;
        }

        const checkInterpolatedArg = (reportNode: AstNode, skipDirectTemplateLiteral: boolean): void => {
          if (skipDirectTemplateLiteral && firstArg.type === "TemplateLiteral") return;
          const resolvedArg = resolveConstExpr(firstArg, context);
          if (resolvedArg === undefined || isSqlTaggedExpression(resolvedArg, sqlTags)) return;
          const { text, hasDynamic } = collectDynamicStringText(resolvedArg, context);
          if (hasDynamic && looksLikeSqlText(text, true)) {
            context.report({ node: reportNode, messageId: "interpolatedSql" });
          }
        };

        const callee = unwrapExpression(node.callee);
        if (callee?.type === "Identifier") {
          const calleeName = getIdentifierName(callee);
          if (calleeName !== undefined && sqlIdentifierAliases.has(calleeName)) {
            if (!isStaticString(resolveConstExpr(firstArg, context))) {
              context.report({ node, messageId: "dynamicIdentifier" });
            }
            return;
          }
          if (calleeName !== undefined && querySinkAliases.has(calleeName)) {
            checkInterpolatedArg(node, false);
          }
          return;
        }
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);
        const calleeObj = unwrapExpression(callee.object);
        const objName =
          calleeObj?.type === "MemberExpression" ? getMemberPropertyName(calleeObj) : getIdentifierName(calleeObj);

        if (method === "identifier" && objName !== undefined && sqlObjectAliases.has(objName)) {
          if (!isStaticString(resolveConstExpr(firstArg, context))) {
            context.report({ node, messageId: "dynamicIdentifier" });
          }
          return;
        }

        const resolvedFirst = resolveConstExpr(firstArg, context) ?? firstArg;
        if (usesDrizzle && method === "execute" && isRawExecuteArgument(resolvedFirst, sqlTags)) {
          context.report({ node, messageId: "rawExecute" });
          return;
        }
        if (
          usesPgDriver &&
          method !== undefined &&
          PG_DRIVER_METHODS.has(method) &&
          isDynamicPgQueryArgument(resolvedFirst, sqlTags)
        ) {
          context.report({ node, messageId: "dynamicDriverQuery" });
          return;
        }
        if (method !== undefined && QUERY_SINK_METHODS.has(method)) {
          checkInterpolatedArg(firstArg, true);
        }
      },
      TemplateLiteral(node) {
        if ((node.expressions?.length ?? 0) === 0) return;
        const parent = node.parent;
        if (parent?.type === "TaggedTemplateExpression") {
          // Only skip parameterized `sql` tags; non-SQL tags like `dedent` / `String.raw` still interpolate raw SQL.
          if (isSqlTaggedExpression(parent, sqlTags)) return;
          const grandParent = parent.parent;
          const insideSink =
            grandParent?.type === "CallExpression" &&
            grandParent.arguments?.[0] === parent &&
            isQuerySinkCall(grandParent);
          if (looksLikeSqlTemplate(node, insideSink, context)) {
            context.report({ node: parent, messageId: "interpolatedSql" });
          }
          return;
        }

        if (parent?.type === "CallExpression" && parent.arguments?.[0] === node && isRawSqlCall(parent)) {
          return;
        }

        const insideSink =
          parent?.type === "CallExpression" && parent.arguments?.[0] === node && isQuerySinkCall(parent);

        if (!insideSink && isNonSqlMessageContext(node)) {
          return;
        }

        if (looksLikeSqlTemplate(node, insideSink, context)) {
          context.report({ node, messageId: "interpolatedSql" });
        }
      },
    };
  },
};
