import {
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getStringValue,
  isAstNode,
  isTransparentWrapper,
  resolveConstExpr,
  resolveStaticBoolean,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const SELECT_COLUMNS_ARG_INDEX = new Map<string, number>([
  ["select", 0],
  ["selectDistinct", 0],
  ["selectDistinctOn", 1],
]);

const RELATIONAL_FIND_METHODS = new Set(["findMany", "findFirst"]);

const DRIZZLE_HANDLE_NAME = /^(?:db|tx|trx|drizzle|database)$|(?:Db|Tx)$/;

function isDrizzleSource(source: string): boolean {
  return source === "drizzle-orm" || source.startsWith("drizzle-orm/");
}

function isDrizzleReceiver(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  const name = target.type === "MemberExpression" ? getMemberPropertyName(target) : getIdentifierName(target);
  return name !== undefined && DRIZZLE_HANDLE_NAME.test(name);
}

function hasExplicitLiteralColumns(node: AstNode | undefined): boolean {
  const target = unwrapExpression(node);
  if (target?.type !== "ObjectExpression") return false;
  const props = target.properties ?? [];
  return props.length > 0 && props.every((prop) => prop.type === "Property");
}

const JOINS = new Set(["leftJoin", "innerJoin", "rightJoin", "fullJoin", "crossJoin"]);

/** The tables a `.select()` reads, from `.from(t)` and the joins after it, or undefined when it has no `.from()`. */
function selectSources(node: AstNode): readonly AstNode[] | undefined {
  const sources: AstNode[] = [];
  let hasFrom = false;
  let prev: AstNode = node;
  let current: AstNode | null | undefined = node.parent;
  while (current !== null && current !== undefined) {
    if (current.type === "CallExpression" && current.callee === prev) {
      const method = getMemberPropertyName(unwrapExpression(current.callee));
      const source = current.arguments?.[0];
      if (method === "from") hasFrom = true;
      if (source !== undefined && (method === "from" || JOINS.has(method ?? ""))) sources.push(source);
    } else if (!isTransparentWrapper(current) && !(current.type === "MemberExpression" && current.object === prev)) {
      break;
    }
    prev = current;
    current = current.parent;
  }
  return hasFrom ? sources : undefined;
}

/** A subquery or CTE, `query.as("sq")` or `db.$with("sq").as(query)`: its own `.select()` names the columns. */
function isSubquery(source: AstNode, context: RuleContext): boolean {
  const target = resolveConstExpr(source, context);
  const callee = target?.type === "CallExpression" ? unwrapExpression(target.callee) : undefined;
  return callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "as";
}

/** `{ u: users }` over `.from(users)` selects every column of the table. */
function namesWholeTable(fields: AstNode | undefined, sources: readonly AstNode[], context: RuleContext): boolean {
  const tables = new Set(
    sources.filter((source) => !isSubquery(source, context)).map((source) => getIdentifierName(source)),
  );
  return (unwrapExpression(fields)?.properties ?? []).some((prop) => {
    const name = isAstNode(prop.value) ? getIdentifierName(unwrapExpression(prop.value)) : undefined;
    return name !== undefined && tables.has(name);
  });
}

const DRIZZLE_WRITE_METHODS = new Set(["insert", "update", "delete"]);

function isChainedFromWriteMethod(node: AstNode): { readonly fromWrite: boolean; readonly hasDrizzleHandle: boolean } {
  let current: AstNode | undefined = unwrapExpression(node.callee);
  let fromWrite = false;
  let hasDrizzleHandle = false;
  while (current !== undefined) {
    if (current.type === "MemberExpression") {
      const prop = getMemberPropertyName(current);
      if (prop !== undefined && DRIZZLE_WRITE_METHODS.has(prop)) {
        fromWrite = true;
        if (isDrizzleReceiver(current.object)) hasDrizzleHandle = true;
      }
      current = unwrapExpression(current.object);
      continue;
    }
    if (current.type === "CallExpression") {
      current = unwrapExpression(current.callee);
      continue;
    }
    break;
  }
  return { fromWrite, hasDrizzleHandle };
}

function reportMissingOrHiddenColumns(
  context: RuleContext,
  node: AstNode,
  fields: AstNode | undefined,
  name: string,
): void {
  if (fields === undefined) {
    context.report({ node, messageId: "selectStar", data: { name } });
  } else if (!hasExplicitLiteralColumns(fields)) {
    context.report({ node: fields, messageId: "columnsHidden", data: { name } });
  }
}

/** `db.query.users.findMany({ columns })`. */
function checkRelationalFind(context: RuleContext, node: AstNode, name: string, usesDrizzle: boolean): void {
  const tableMember = unwrapExpression(unwrapExpression(node.callee)?.object);
  if (tableMember?.type !== "MemberExpression") return;
  const queryMember = unwrapExpression(tableMember.object);
  if (queryMember?.type !== "MemberExpression" || getMemberPropertyName(queryMember) !== "query") return;
  if (!usesDrizzle && !isDrizzleReceiver(queryMember.object)) return;

  const opts = unwrapExpression(node.arguments?.[0]);
  const value = opts?.type === "ObjectExpression" ? getObjectProperty(opts, "columns")?.value : undefined;
  const columns = isAstNode(value) ? value : undefined;
  const picks = (unwrapExpression(columns)?.properties ?? []).map((prop) => prop.value);
  // `{ password: false }` alone returns every other column, new ones included.
  if (picks.length > 0 && picks.every((pick) => isAstNode(pick) && resolveStaticBoolean(pick, context) === false)) {
    context.report({ node: columns ?? node, messageId: "columnsHidden", data: { name } });
    return;
  }
  reportMissingOrHiddenColumns(context, node, columns, name);
}

function checkSelect(context: RuleContext, node: AstNode, fields: AstNode | undefined, name: string): void {
  const sources = selectSources(node);
  if (sources === undefined) return;
  if (fields === undefined && sources.every((source) => isSubquery(source, context))) return;
  if (fields !== undefined && namesWholeTable(fields, sources, context)) {
    context.report({ node: fields, messageId: "columnsHidden", data: { name } });
    return;
  }
  reportMissingOrHiddenColumns(context, node, fields, name);
}

export const requireSelectColumns: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require an explicit literal column object on Drizzle `.select()`, `.selectDistinct()`, `.selectDistinctOn()`, relational `.find*()`, and `.returning()` calls to avoid `SELECT *` / `RETURNING *` over-fetching.",
    },
    messages: {
      selectStar:
        "`.{{name}}()` without a column object runs `SELECT *` / `RETURNING *` and can leak sensitive columns. Pass an explicit literal object naming each column, e.g. `.{{name}}({ id: users.id })`.",
      columnsHidden:
        "Pass `.{{name}}()` a non-empty literal object of columns, with no spreads, whole tables, `false`-only picks or helpers like `getTableColumns()`, so every returned column is explicit at the call site.",
    },
    schema: [],
  },
  create(context) {
    let usesDrizzle = false;

    return {
      ImportDeclaration(node) {
        const source = getStringValue(node.source);
        if (source !== undefined && isDrizzleSource(source)) {
          usesDrizzle = true;
        }
      },
      CallExpression(node) {
        const callee = unwrapExpression(node.callee);
        if (callee?.type !== "MemberExpression") return;
        const name = getMemberPropertyName(callee);
        if (name === undefined) return;

        if (RELATIONAL_FIND_METHODS.has(name)) {
          checkRelationalFind(context, node, name, usesDrizzle);
          return;
        }

        if (name === "returning") {
          const chain = isChainedFromWriteMethod(node);
          if (!chain.fromWrite || (!usesDrizzle && !chain.hasDrizzleHandle)) return;
          reportMissingOrHiddenColumns(context, node, node.arguments?.[0], name);
          return;
        }

        const argIndex = SELECT_COLUMNS_ARG_INDEX.get(name);
        if (argIndex === undefined || (!usesDrizzle && !isDrizzleReceiver(callee.object))) return;
        checkSelect(context, node, node.arguments?.[argIndex], name);
      },
    };
  },
};
