import {
  closest,
  enclosingFunction,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  isAstNode,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const STEPS = new Set(["+", "-"]);
/** The database holds the row, or refuses the second of two writers. */
const HOLDS_ROW =
  /\.for\(\s*["'`](?:no key )?update|\bFOR (?:NO KEY )?UPDATE\b|isolationLevel|SERIALIZABLE|REPEATABLE READ|\.forUpdate\(/i;

/** A number that says which version was read. Such code compares it before it writes. */
const VERSIONS = /^(?:lock|revision|version)/i;

/** `row.balance` in `{ balance: row.balance - amount }`: what was read before, written as text. */
function readBefore(property: AstNode, context: RuleContext): string | undefined {
  const value = isAstNode(property.value) ? unwrapExpression(property.value) : undefined;
  if (value?.type !== "BinaryExpression" || !STEPS.has(value.operator ?? "")) return undefined;
  const key = getPropertyName(property.key, Boolean(property.computed)) ?? "";
  if (VERSIONS.test(key)) return undefined;
  const read = [value.left, value.right].map((side) => unwrapExpression(side));
  const old = read.find((side) => side?.type === "MemberExpression" && getMemberPropertyName(side) === key);
  return old === undefined ? undefined : context.sourceCode.getText(old);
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
          // Read once more, in the `where` of the same statement: it writes only when nothing changed.
          if (old === undefined || getText(statement).split(old).length > 2) continue;
          if (HOLDS_ROW.test(getText(within))) continue;
          const column = getPropertyName(property.key) ?? "";
          context.report({ node: property, messageId: "staleWrite", data: { old, column } });
        }
      },
    };
  },
};
