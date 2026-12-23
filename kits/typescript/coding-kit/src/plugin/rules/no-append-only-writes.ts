import {
  getIdentifierName,
  getMemberPropertyName,
  getStringValue,
  isTransparentWrapper,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

interface NoAppendOnlyWritesOptions {
  readonly tables?: readonly string[];
  readonly sqlTables?: readonly string[];
  readonly sqlTags?: readonly string[];
}

function toSnakeCase(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

function stripSqlCommentsAndStrings(sqlText: string): string {
  // Single pass prevents `'--'` or `'/*'` inside SQL string literals from eating real statements.
  // A comment with no end runs to the end: looking for its end from each `/*` again took 0.5 s for 120 KB.
  return sqlText.replace(/'(?:''|[^'])*'|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g, (match) =>
    match.startsWith("'") ? "''" : " ",
  );
}

function isChainedWithOnConflictDoUpdate(node: AstNode): boolean {
  let prev: AstNode = node;
  let cur = node.parent;
  while (cur !== null && cur !== undefined) {
    if (isTransparentWrapper(cur)) {
      prev = cur;
      cur = cur.parent;
      continue;
    }
    if (cur.type === "MemberExpression" && cur.object === prev) {
      if (getMemberPropertyName(cur) === "onConflictDoUpdate") return true;
      prev = cur;
      cur = cur.parent;
      continue;
    }
    if (cur.type === "CallExpression" && cur.callee === prev) {
      prev = cur;
      cur = cur.parent;
      continue;
    }
    break;
  }
  return false;
}

const SQL_WRITE_TABLE_RE =
  /\b(?:UPDATE(?:\s+ONLY)?|DELETE\s+FROM(?:\s+ONLY)?|TRUNCATE(?:\s+TABLE)?(?:\s+ONLY)?|MERGE\s+INTO)\s+(?:["`]?\w+["`]?\.)?["`]?(\w+)["`]?/gi;
const SQL_INSERT_TABLE_RE = /\bINSERT\s+INTO\s+(?:["`]?\w+["`]?\.)?["`]?(\w+)["`]?/gi;
const SQL_DO_UPDATE_RE = /\bDO\s+UPDATE\b/i;

function findSqlAppendOnlyViolation(text: string, sqlTables: ReadonlySet<string>): string | undefined {
  if (sqlTables.size === 0) return undefined;
  const cleaned = stripSqlCommentsAndStrings(text);
  for (const statement of cleaned.split(";")) {
    SQL_WRITE_TABLE_RE.lastIndex = 0;
    let match = SQL_WRITE_TABLE_RE.exec(statement);
    while (match !== null) {
      const table = match[1];
      if (table !== undefined && sqlTables.has(table.toLowerCase())) {
        return table;
      }
      match = SQL_WRITE_TABLE_RE.exec(statement);
    }

    // Check each INSERT clause independently up to the next INSERT so CTEs inserting into an
    // append-only table followed by an upsert into a mutable table do not false-positive.
    SQL_INSERT_TABLE_RE.lastIndex = 0;
    const inserts: { readonly table: string; readonly index: number }[] = [];
    let insMatch = SQL_INSERT_TABLE_RE.exec(statement);
    while (insMatch !== null) {
      if (insMatch[1] !== undefined) {
        inserts.push({ table: insMatch[1], index: insMatch.index });
      }
      insMatch = SQL_INSERT_TABLE_RE.exec(statement);
    }
    for (let i = 0; i < inserts.length; i += 1) {
      const cur = inserts[i];
      if (cur === undefined) continue;
      const sliceEnd = inserts[i + 1]?.index ?? statement.length;
      const segment = statement.slice(cur.index, sliceEnd);
      if (SQL_DO_UPDATE_RE.test(segment) && sqlTables.has(cur.table.toLowerCase())) {
        return cur.table;
      }
    }
  }
  return undefined;
}

function getTargetTableName(node: AstNode | undefined): string | undefined {
  const target = unwrapExpression(node);
  if (target === undefined) return undefined;
  if (target.type === "MemberExpression") return getMemberPropertyName(target);
  return getIdentifierName(target);
}

function getRawSqlText(node: AstNode | undefined): string | undefined {
  const direct = getStringValue(node);
  if (direct !== undefined) return direct;
  const target = unwrapExpression(node);
  if (target?.type === "TemplateLiteral") {
    return (target.quasis ?? []).map((q) => q.value.cooked ?? q.value.raw).join(" $EXPR ");
  }
  return undefined;
}

export const noAppendOnlyWrites: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow `UPDATE`, `DELETE`, `TRUNCATE`, `MERGE`, and `ON CONFLICT DO UPDATE` writes on configured append-only ledger/audit tables.",
    },
    messages: {
      immutableWrite:
        "Table `{{table}}` is append-only and cannot be mutated with `UPDATE`, `DELETE`, `TRUNCATE`, or `MERGE`. Insert a new compensating or superseding event row instead.",
      immutableUpsert:
        "Table `{{table}}` is append-only and cannot use `onConflictDoUpdate` / `DO UPDATE`. Use `onConflictDoNothing` or insert a new event row instead.",
    },
    schema: [
      {
        type: "object",
        properties: {
          tables: { type: "array", items: { type: "string" } },
          sqlTables: { type: "array", items: { type: "string" } },
          sqlTags: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as NoAppendOnlyWritesOptions;
    const tables = new Set<string>(options.tables ?? []);
    const sqlTables = new Set<string>(
      [...(options.sqlTables ?? []), ...(options.tables ?? []).flatMap((t) => [t, toSnakeCase(t)])].map((t) =>
        t.toLowerCase(),
      ),
    );
    const sqlTags = new Set<string>(options.sqlTags ?? ["sql"]);

    if (tables.size === 0 && sqlTables.size === 0) {
      return {};
    }

    return {
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);
        const firstArg = node.arguments?.[0];
        if (method === undefined || firstArg === undefined) return;

        const targetName = getTargetTableName(firstArg);
        if ((method === "update" || method === "delete") && targetName !== undefined && tables.has(targetName)) {
          context.report({ node, messageId: "immutableWrite", data: { table: targetName } });
          return;
        }

        if (
          method === "insert" &&
          targetName !== undefined &&
          tables.has(targetName) &&
          isChainedWithOnConflictDoUpdate(node)
        ) {
          context.report({ node, messageId: "immutableUpsert", data: { table: targetName } });
          return;
        }

        if (method === "raw") {
          const objName = getIdentifierName(unwrapExpression(callee.object));
          const rawText = getRawSqlText(firstArg);
          if (objName !== undefined && sqlTags.has(objName) && rawText !== undefined) {
            const hit = findSqlAppendOnlyViolation(rawText, sqlTables);
            if (hit !== undefined) {
              context.report({ node, messageId: "immutableWrite", data: { table: hit } });
            }
          }
        }
      },
      TaggedTemplateExpression(node) {
        const tag = getIdentifierName(unwrapExpression(node.tag));
        if (tag === undefined || !sqlTags.has(tag)) return;
        const quasi = node.quasi;
        if (quasi === null || quasi === undefined) return;
        const combined = (quasi.quasis ?? []).map((q) => q.value.cooked ?? q.value.raw).join(" $EXPR ");
        const hit = findSqlAppendOnlyViolation(combined, sqlTables);
        if (hit !== undefined) {
          context.report({ node, messageId: "immutableWrite", data: { table: hit } });
        }
      },
    };
  },
};
