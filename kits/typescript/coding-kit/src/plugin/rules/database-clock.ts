import {
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAstNode,
  unwrapExpression,
  type AstNode,
  type RuleModule,
} from "../ast.ts";

const DRIZZLE_WRITE_METHODS = new Set(["values", "set", "onConflictDoUpdate"]);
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

function isInsideDrizzleWriteCall(objNode: AstNode): boolean {
  const parent = objNode.parent;
  if (parent?.type === "CallExpression") {
    const callee = unwrapExpression(parent.callee);
    if (callee?.type === "MemberExpression") {
      const method = getMemberPropertyName(callee);
      return method !== undefined && DRIZZLE_WRITE_METHODS.has(method);
    }
  }
  if (parent?.type === "ArrayExpression") {
    return isInsideDrizzleWriteCall(parent);
  }
  if (parent?.type === "Property" && getPropertyName(parent.key, Boolean(parent.computed)) === "set") {
    return parent.parent !== null && parent.parent !== undefined && isInsideDrizzleWriteCall(parent.parent);
  }
  return false;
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
    const allowedDefaults = new Set<string>(options.allowDefaultNowColumns ?? ["created_at"]);
    const sqlTags = new Set<string>(options.sqlTags ?? ["sql"]);

    return {
      CallExpression(node) {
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
      ObjectExpression(node) {
        if (!isInsideDrizzleWriteCall(node)) return;
        for (const prop of node.properties ?? []) {
          if (prop.type !== "Property") continue;
          const key = getPropertyName(prop.key, Boolean(prop.computed));
          if (key === undefined || !key.endsWith(suffix)) continue;
          const val = isAstNode(prop.value) ? prop.value : undefined;
          for (const branch of unwrapBranchValues(val)) {
            if (isNewDateZeroArgs(branch)) {
              context.report({ node: branch, messageId: "appClock", data: { column: key, clock } });
            } else if (isTxStartClockTemplate(branch, sqlTags)) {
              context.report({ node: branch, messageId: "txStartClock" });
            }
          }
        }
      },
    };
  },
};
