import {
  closest,
  enclosingFunction,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  isAstNode,
  nameOf,
  resolveConstExpr,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const STEPS = new Set(["+", "-"]);
/** The database holds the row, or refuses the second of two writers, or one worker claimed it before. */
const HOLDS_ROW =
  /\.for\(\s*["'`](?:no key )?update|\bFOR (?:NO KEY )?UPDATE\b|isolationLevel|SERIALIZABLE|REPEATABLE READ|\.forUpdate\(|\b(?:claimed|leased)\b/i;

/** A number that says which version was read. Such code compares it before it writes. */
const VERSIONS = /^(?:lock|revision|version)/i;

/** `Number(row.balance)` and `Math.max(0, row.balance - amount)`. */
const NUMBERS = /^(?:Number|ceil|floor|max|min|parseFloat|parseInt|round|trunc)$/;

/** `row.balance` in `row.balance - amount`, `(row.balance ?? 0) + 1` and `Math.max(0, row.balance - 1)`. */
function addedTo(
  node: AstNode | null | undefined,
  key: string,
  context: RuleContext,
  isSum = false,
): AstNode | undefined {
  const target = resolveConstExpr(node, context);
  if (target?.type === "MemberExpression") return isSum && getMemberPropertyName(target) === key ? target : undefined;
  if (target?.type === "LogicalExpression") return addedTo(target.left, key, context, isSum);
  const isStep = target?.type === "BinaryExpression" && STEPS.has(target.operator ?? "");
  const isNumber = target?.type === "CallExpression" && NUMBERS.test(nameOf(target.callee) ?? "");
  const parts = isStep ? [target.left, target.right] : isNumber ? (target.arguments ?? []) : [];
  // `row.title + " (copy)"` counts nothing.
  if (isStep && parts.some((part) => typeof unwrapExpression(part)?.value === "string")) return undefined;
  for (const part of parts) {
    const found = addedTo(part, key, context, isSum || isStep);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** `row.balance` in `{ balance: row.balance - amount }`: what was read before, written as text. */
function readBefore(property: AstNode, context: RuleContext): string | undefined {
  const key = getPropertyName(property.key, Boolean(property.computed)) ?? "";
  if (VERSIONS.test(key) || !isAstNode(property.value)) return undefined;
  const old = addedTo(property.value, key, context);
  return old === undefined ? undefined : context.sourceCode.getText(old);
}

/** The old value read once more, in the `where` of the same statement: it writes only when nothing changed. */
function isCompared(statement: AstNode, old: string, context: RuleContext): boolean {
  let found = false;
  walkAst(statement, (node) => {
    const isOption = node.type === "Property" && getPropertyName(node.key) === "where" && isAstNode(node.value);
    const asked = isMethod(node, "where") ? (node.arguments ?? []) : isOption ? [node.value] : [];
    for (const part of asked) {
      walkAst(isAstNode(part) ? part : undefined, (inner) => {
        found ||= context.sourceCode.getText(inner) === old;
      });
    }
  });
  return found;
}

function isMethod(call: AstNode | null | undefined, name: string): boolean {
  return call?.type === "CallExpression" && getMemberPropertyName(unwrapExpression(call.callee)) === name;
}

/** The new values of `db.update(table).set(values)` and `prisma.post.update({ where, data })`. */
function writtenValues(call: AstNode): AstNode | undefined {
  const [first] = call.arguments ?? [];
  const values = unwrapExpression(first);
  if (values?.type !== "ObjectExpression") return undefined;
  const callee = unwrapExpression(call.callee);
  if (isMethod(call, "set")) return isMethod(unwrapExpression(callee?.object), "update") ? values : undefined;
  const data = isMethod(call, "update") || isMethod(call, "updateMany") ? getObjectProperty(values, "data") : undefined;
  return isAstNode(data?.value) ? unwrapExpression(data.value) : undefined;
}

export const noStaleWrite: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse an update that counts on a value read earlier (`{ balance: row.balance - amount }`): of two requests at once, one is lost. Let the database count, lock the row, or compare the old value in `where`.",
    },
    messages: {
      staleWrite:
        "`{{old}}` was read before this write. Two requests at once read the same value, and one of the changes is lost. Let the database count (`{{column}}: sql`…`` with the column in it, or Prisma's `increment`), or lock the row first.",
    },
    schema: [],
  },
  create(context) {
    const { getText } = context.sourceCode;
    return {
      CallExpression(node) {
        const values = writtenValues(node);
        if (values?.type !== "ObjectExpression") return;
        const statement = closest(node, ({ type }) => /Statement$|Declaration$/.test(type)) ?? node;
        const within = enclosingFunction(enclosingFunction(node)) ?? enclosingFunction(node);
        for (const property of values.properties ?? []) {
          const old = property.type === "Property" ? readBefore(property, context) : undefined;
          if (old === undefined || isCompared(statement, old, context)) continue;
          if (HOLDS_ROW.test(getText(within))) continue;
          const column = getPropertyName(property.key) ?? "";
          context.report({ node: property, messageId: "staleWrite", data: { old, column } });
        }
      },
    };
  },
};
