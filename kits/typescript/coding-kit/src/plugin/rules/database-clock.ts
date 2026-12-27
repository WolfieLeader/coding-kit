import {
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  isAstNode,
  resolveConstExpr,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const TX_START_CLOCK_SQL =
  /\b(?:now\s*\(\s*\)|transaction_timestamp\s*\(\s*\)|statement_timestamp\s*\(\s*\)|current_timestamp\b|localtimestamp\b)/i;
const PREDICATE_SQL = /(?:<>|!=|<=|>=|[<>]|(?<!=)=(?!=)|\b(?:SELECT|BETWEEN|IS|IN|LIKE|AND|OR|NOT)\b)/i;

/** `updated_at` for `timestamp("updated_at", { withTimezone: true }).notNull()`, the column that a chain builds. */
function builtColumn(node: AstNode | null | undefined): string | undefined {
  const call = unwrapExpression(node);
  if (call?.type !== "CallExpression") return undefined;
  const callee = unwrapExpression(call.callee);
  return (
    (callee?.type === "MemberExpression" ? builtColumn(callee.object) : undefined) ??
    getStringValue(call.arguments?.[0])
  );
}

interface DatabaseClockOptions {
  readonly columnSuffix?: string;
  readonly clockIdentifier?: string;
  readonly allowDefaultNowColumns?: readonly string[];
  readonly sqlTags?: readonly string[];
}

function isNewDateZeroArgs(rawNode: AstNode | null | undefined): boolean {
  const node = unwrapExpression(rawNode);
  return (
    node?.type === "NewExpression" &&
    getIdentifierName(unwrapExpression(node.callee)) === "Date" &&
    (node.arguments?.length ?? 0) === 0
  );
}

function isTxStartClockTemplate(rawNode: AstNode | null | undefined, sqlTags: ReadonlySet<string>): boolean {
  const node = unwrapExpression(rawNode);
  if (node?.type !== "TaggedTemplateExpression") return false;
  const tag = getIdentifierName(unwrapExpression(node.tag));
  if (tag === undefined || !sqlTags.has(tag)) return false;
  const combined = (node.quasi?.quasis ?? []).map((q) => q.value.cooked ?? q.value.raw).join(" ");
  if (!TX_START_CLOCK_SQL.test(combined)) return false;
  const stripped = combined.replace(/=>/g, " ");
  return !PREDICATE_SQL.test(stripped);
}

function unwrapBranchValues(rawNode: AstNode | null | undefined): AstNode[] {
  const node = unwrapExpression(rawNode);
  if (node === undefined) return [];
  if (node.type === "ConditionalExpression") {
    return [
      ...(isAstNode(node.consequent) ? unwrapBranchValues(node.consequent) : []),
      ...unwrapBranchValues(node.alternate),
    ];
  }
  if (node.type === "LogicalExpression") {
    return [...unwrapBranchValues(node.left), ...unwrapBranchValues(node.right)];
  }
  return [node];
}

/**
 * Whether `db.insert(orders)` is what a chain starts with, also through a const and
 * `db.insert(orders).overridingSystemValue()`. `Object.values(row)`, a cache and a `Map` write to no table.
 */
function isWriteTo(node: AstNode | null | undefined, method: "insert" | "update", context: RuleContext): boolean {
  let call = resolveConstExpr(node, context);
  for (let depth = 0; depth < 4 && call?.type === "CallExpression"; depth += 1) {
    const callee = unwrapExpression(call.callee);
    if (getMemberPropertyName(callee) === method) return call.arguments?.[0] !== undefined;
    call = resolveConstExpr(callee?.object, context);
  }
  return false;
}

/** What `db.insert(table).values(row)`, `.values([row])`, `db.update(table).set(row)` and `.onConflictDoUpdate({ set: row })` write. */
function writtenRows(call: AstNode, context: RuleContext): readonly AstNode[] {
  const callee = unwrapExpression(call.callee);
  const given = resolveConstExpr(call.arguments?.[0], context);
  let rows: readonly (AstNode | null | undefined)[] = [];
  switch (getMemberPropertyName(callee)) {
    case "values":
      if (isWriteTo(callee?.object, "insert", context))
        rows = given?.type === "ArrayExpression" ? (given.elements ?? []) : [given];
      break;
    case "set":
      if (isWriteTo(callee?.object, "update", context)) rows = [given];
      break;
    case "onConflictDoUpdate": {
      const set = getObjectProperty(given, "set")?.value;
      if (isAstNode(set)) rows = [set];
      break;
    }
    default:
  }
  return rows.flatMap((row) => {
    const literal = resolveConstExpr(row, context);
    return literal?.type === "ObjectExpression" ? [literal] : [];
  });
}

export const databaseClock: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Enforce database clock discipline on Drizzle writes: avoid app-server `new Date()`, transaction-start `now()` drift, and `.defaultNow()` on non-creation columns.",
    },
    messages: {
      appClock:
        "Column `{{column}}` uses app-server `new Date()`, which can skew against database lock order. Read time from {{clock}} instead.",
      txStartClock:
        "Transaction-start SQL clocks (`now()`, `CURRENT_TIMESTAMP`, `transaction_timestamp()`) freeze before row locks are acquired. Read `clock_timestamp()` once after locks.",
      nonCreationDefaultNow:
        "`.defaultNow()` on `{{column}}` uses transaction-start time; restrict `.defaultNow()` to creation columns ({{allowed}}) or set timestamps explicitly from the DB clock.",
    },
    schema: [
      {
        type: "object",
        properties: {
          columnSuffix: { type: "string" },
          clockIdentifier: { type: "string" },
          allowDefaultNowColumns: { type: "array", items: { type: "string" } },
          sqlTags: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as DatabaseClockOptions;
    const suffix = options.columnSuffix ?? "At";
    const clock = options.clockIdentifier ?? "the database clock";
    const allowedDefaults = new Set<string>(options.allowDefaultNowColumns ?? ["created_at", "createdAt"]);
    const sqlTags = new Set<string>(options.sqlTags ?? ["sql"]);
    /** `const now = new Date()` can go to many columns, and is one mistake. */
    const reported = new Set<AstNode>();

    const checkRow = (row: AstNode): void => {
      for (const prop of row.properties ?? []) {
        if (prop.type !== "Property") continue;
        const key = getPropertyName(prop.key, Boolean(prop.computed));
        if (key === undefined || !key.endsWith(suffix)) continue;
        const val = isAstNode(prop.value) ? resolveConstExpr(prop.value, context) : undefined;
        for (const branch of unwrapBranchValues(val).map((part) => resolveConstExpr(part, context) ?? part)) {
          if (reported.has(branch)) continue;
          if (isNewDateZeroArgs(branch)) {
            reported.add(branch);
            context.report({ node: branch, messageId: "appClock", data: { column: key, clock } });
          } else if (isTxStartClockTemplate(branch, sqlTags)) {
            reported.add(branch);
            context.report({ node: branch, messageId: "txStartClock" });
          }
        }
      }
    };

    return {
      CallExpression(node) {
        for (const row of writtenRows(node, context)) checkRow(row);
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression" || getMemberPropertyName(callee) !== "defaultNow") return;
        const colName = builtColumn(callee.object);
        if (colName !== undefined && !allowedDefaults.has(colName)) {
          context.report({
            node,
            messageId: "nonCreationDefaultNow",
            data: { column: colName, allowed: [...allowedDefaults].join(", ") },
          });
        }
      },
    };
  },
};
