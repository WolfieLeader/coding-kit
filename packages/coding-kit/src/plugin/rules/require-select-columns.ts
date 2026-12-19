import {
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getStringValue,
  isAstNode,
  isTransparentWrapper,
  unwrapExpression,
  type AstNode,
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

function isChainedWithFrom(node: AstNode): boolean {
  let prev: AstNode = node;
  let current: AstNode | null | undefined = node.parent;
  while (current !== null && current !== undefined) {
    if (isTransparentWrapper(current)) {
      prev = current;
      current = current.parent;
      continue;
    }
    if (current.type === "MemberExpression" && current.object === prev) {
      if (getMemberPropertyName(current) === "from") {
        return true;
      }
      prev = current;
      current = current.parent;
      continue;
    }
    if (current.type === "CallExpression" && current.callee === prev) {
      prev = current;
      current = current.parent;
      continue;
    }
    break;
  }
  return false;
}

export const requireSelectColumns: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Require an explicit literal column object on Drizzle `.select()`, `.selectDistinct()`, and `.selectDistinctOn()` calls to avoid `SELECT *` over-fetching.",
    },
    messages: {
      selectStar:
        "`.{{name}}()` without a column object runs `SELECT *` and can leak sensitive columns. Pass an explicit literal object naming each column, e.g. `.{{name}}({ id: users.id })`.",
      columnsHidden:
        "Pass `.{{name}}()` a non-empty literal object with no spreads or helpers like `getTableColumns()` so every selected column is explicit at the call site.",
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
          const tableMember = unwrapExpression(callee.object);
          if (tableMember?.type !== "MemberExpression") return;
          const queryMember = unwrapExpression(tableMember.object);
          if (queryMember?.type !== "MemberExpression" || getMemberPropertyName(queryMember) !== "query") {
            return;
          }
          if (!usesDrizzle && !isDrizzleReceiver(queryMember.object)) return;
          const opts = unwrapExpression(node.arguments?.[0]);
          const columnsProp = opts?.type === "ObjectExpression" ? getObjectProperty(opts, "columns") : undefined;
          const columnsVal = columnsProp !== undefined && isAstNode(columnsProp.value) ? columnsProp.value : undefined;
          if (columnsVal === undefined) {
            context.report({ node, messageId: "selectStar", data: { name } });
          } else if (!hasExplicitLiteralColumns(columnsVal)) {
            context.report({ node: columnsVal, messageId: "columnsHidden", data: { name } });
          }
          return;
        }

        const argIndex = SELECT_COLUMNS_ARG_INDEX.get(name);
        if (argIndex === undefined) return;

        // Require a `.select(...).from(...)` chain AND either a `drizzle-orm` import in the file
        // or a Drizzle-style `db`/`tx` handle so TypeORM/Knex/DOM/D3 `.select()` calls stay quiet.
        if (!isChainedWithFrom(node)) return;
        if (!usesDrizzle && !isDrizzleReceiver(callee.object)) return;

        const fields = node.arguments?.[argIndex];
        if (fields === undefined) {
          context.report({ node, messageId: "selectStar", data: { name } });
        } else if (!hasExplicitLiteralColumns(fields)) {
          context.report({ node: fields, messageId: "columnsHidden", data: { name } });
        }
      },
    };
  },
};
