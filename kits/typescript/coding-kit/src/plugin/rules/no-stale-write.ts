import {
  closest,
  enclosingFunction,
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  isAstNode,
  nameOf,
  pickedFrom,
  resolveConstExpr,
  resolveStaticString,
  someNode,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

const STEPS = new Set(["*", "+", "-", "/"]);
/** SQL with which the database holds the row, or refuses the second of two writers. */
const HOLDS_IN_SQL = /\bFOR\s+(?:NO\s+KEY\s+)?UPDATE\b|\bSERIALIZABLE\b|\bREPEATABLE\s+READ\b/i;
const LETS_BOTH_WRITE = /^read (?:un)?committed$/i;
const READS_TABLE = /^(?:from|(?:cross|full|inner|left|right)Join)$/;
/**
 * One worker took this very row, and no other gets it until it is done: `claimed.attempts`, `claimedJob.attempts`. A
 * `claimedCoupon` is one that a customer used.
 */
const CLAIMED =
  /^(?:claimed|leased)(?:batch|deliver(?:ies|y)|email|event|item|job|message|outbox|row|task|webhook|work)?s?$/i;
/** `await claimNextJobs(10)` and `await queue.lease()`. `claimDailyBonus()` hands out no work. */
const CLAIMS =
  /^(?:claim|lease)(?:e?d|\w*(?:batch|deliver(?:ies|y)|email|event|item|job|message|outbox|row|task|webhook|work)s?)?$/i;
/** The column that says which worker has a row. */
const HOLDER = /^(?:claimed|leased|locked)_?by(?:_?id)?$|^(?:claim|lease|lock)_?(?:id|token)$/i;
/** They let a row through that someone else changed. */
const ORDERS = /^(?:gte?|lte?|ne|not)$/;

/** What says which version of a row was read. Such code compares it before it writes. */
const VERSIONS = /^(?:lock|revision|version)|^updated_?at$/i;

/** `Number(row.balance)` and `Math.max(0, row.balance - amount)`. */
const NUMBERS = /^(?:Number|ceil|floor|max|min|parseFloat|parseInt|round|trunc)$/;

/** Where `balance` comes from in `const { balance } = row` and `const [{ balance }] = await load()`. */
function takenFrom(name: AstNode, key: RegExp | string, context: RuleContext): AstNode | undefined {
  const picked = name.type === "Identifier" ? pickedFrom(name, context)?.key : undefined;
  if (picked === undefined || !(typeof key === "string" ? picked === key : key.test(picked))) return undefined;
  const defined = findVariable(name, context)?.defs?.[0]?.node;
  return defined?.type === "VariableDeclarator" ? (defined.init ?? undefined) : undefined;
}

/** `row` in `row.balance`, and in `const { balance } = row`. */
function rowOf(old: AstNode, context: RuleContext): AstNode | undefined {
  return old.type === "MemberExpression" ? (old.object ?? undefined) : takenFrom(old, /./, context);
}

/** `row.balance` in `row.balance - amount`, `(row.balance ?? 0) + 1` and `Math.max(0, row.balance - 1)`. */
function addedTo(
  node: AstNode | null | undefined,
  key: string,
  context: RuleContext,
  isSum = false,
  // What was read, by itself and in a sum: a const can stand in many places, and in half-typed code in itself.
  seen = { alone: new Set<AstNode>(), inSum: new Set<AstNode>() },
): AstNode | undefined {
  const target = resolveConstExpr(node, context);
  if (target?.type === "MemberExpression") return isSum && getMemberPropertyName(target) === key ? target : undefined;
  if (isSum && target !== undefined && takenFrom(target, key, context) !== undefined) return target;
  const read = isSum ? seen.inSum : seen.alone;
  if (target === undefined || read.has(target)) return undefined;
  read.add(target);
  if (target.type === "LogicalExpression") return addedTo(target.left, key, context, isSum, seen);
  const isStep = target.type === "BinaryExpression" && STEPS.has(target.operator ?? "");
  const isNumber = target.type === "CallExpression" && NUMBERS.test(nameOf(target.callee) ?? "");
  const parts = isStep ? [target.left, target.right] : isNumber ? (target.arguments ?? []) : [];
  // `row.title + " (copy)"` counts nothing.
  if (isStep && parts.some((part) => typeof unwrapExpression(part)?.value === "string")) return undefined;
  for (const part of parts) {
    const found = addedTo(part, key, context, isSum || isStep, seen);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** `row.balance` in `{ balance: row.balance - amount }`: what was read before. */
function readBefore(property: AstNode, context: RuleContext): AstNode | undefined {
  const key = getPropertyName(property.key, Boolean(property.computed)) ?? "";
  if (VERSIONS.test(key) || !isAstNode(property.value)) return undefined;
  return addedTo(property.value, key, context);
}

/**
 * `eq(jobs.leaseId, leaseId)`, `{ lockedBy: worker }` and `eq(jobs.status, "claimed")` beside the key of the row: this
 * worker still has it. The `leaseId` of a flat is a key itself.
 */
function asksHolder(part: AstNode, row: string, context: RuleContext): boolean {
  const isEqual = part.type === "CallExpression" && nameOf(part.callee) === "eq";
  const [column, value] = isEqual ? (part.arguments ?? []) : [part.key, part.value];
  const isBeside = (part.parent?.arguments ?? part.parent?.properties ?? []).length > 1;
  if (!isBeside || !isAstNode(value)) return false;
  const name = nameOf(isAstNode(column) ? column : undefined) ?? "";
  if (/^(?:state|status)$/i.test(name)) return /^(?:claimed|leased|locked)$/i.test(getStringValue(value) ?? "");
  return HOLDER.test(name) && !context.sourceCode.getText(value).startsWith(row);
}

/**
 * The old value, or the version of its row, once more in the `where` of the same statement: it writes only when nothing
 * changed. Or the `where` asks whether this worker still has the row.
 */
function isCompared(call: AstNode, old: AstNode, context: RuleContext): boolean {
  const statement = closest(call, ({ type }) => /Statement$|Declaration$/.test(type)) ?? call;
  const { getText } = context.sourceCode;
  const from = rowOf(old, context);
  const row = from === undefined ? "" : getText(from);
  const isSame = ({ parent }: AstNode): boolean =>
    !ORDERS.test((parent?.type === "Property" ? getPropertyName(parent.key) : nameOf(parent?.callee)) ?? "");
  let found = false;
  const read = (node: AstNode): void => {
    const isOption = node.type === "Property" && getPropertyName(node.key) === "where" && isAstNode(node.value);
    const asked = isMethod(node, "where") ? (node.arguments ?? []) : isOption ? [node.value] : [];
    for (const part of asked) {
      walkAst(isAstNode(part) ? resolveConstExpr(part, context) : undefined, (inner) => {
        const owner = VERSIONS.test(getMemberPropertyName(inner) ?? "")
          ? (inner.object ?? undefined)
          : takenFrom(inner, VERSIONS, context);
        const isVersion = owner !== undefined && getText(owner) === row;
        const isOurs = CLAIMED.test(getIdentifierName(inner.callee) ?? "") && getText(inner.arguments?.[0]) === row;
        const isRead = getText(inner) === getText(old) || isVersion;
        found ||= (isRead && isSame(inner)) || isOurs || asksHolder(inner, row, context);
      });
    }
  };
  walkAst(statement, read);
  // `const args = { where, data }; prisma.post.update(args)`: the `where` stands in another statement.
  walkAst(resolveConstExpr(call.arguments?.[0], context), read);
  return found;
}

/** `job` in `const [job] = await claimJobs()` and in `for (const job of claimed)`: a queue handed it out. */
function isClaimed(row: AstNode | null | undefined, context: RuleContext): boolean {
  if (row == null) return false;
  // `const { attempts } = await claimNextJob()` gives the row no name.
  const name = getIdentifierName(unwrapExpression(row)) ?? "";
  const declared = name === "" ? undefined : findVariable(row, context)?.defs?.[0]?.node;
  const loop = declared?.parent?.parent;
  const from = unwrapExpression(loop?.type === "ForOfStatement" ? loop.right : name === "" ? row : declared?.init);
  const made = from?.type === "AwaitExpression" ? unwrapExpression(from.argument) : from;
  return CLAIMED.test(name) || CLAIMS.test(nameOf(made?.callee) ?? "") || CLAIMED.test(getIdentifierName(made) ?? "");
}

function isMethod(call: AstNode | null | undefined, name: string): boolean {
  return call?.type === "CallExpression" && getMemberPropertyName(unwrapExpression(call.callee)) === name;
}

/** `db.select().from(accounts).for("update")`, unless the query it ends reads other tables than `table`. */
function locksRow(call: AstNode, table: string | undefined, context: RuleContext): boolean {
  const isDrizzle = isMethod(call, "for") && /^(?:no key )?update$/i.test(getStringValue(call.arguments?.[0]) ?? "");
  if (!isDrizzle && !isMethod(call, "forUpdate") && !isMethod(call, "forNoKeyUpdate")) return false;
  const tables: string[] = [];
  let step = unwrapExpression(call.callee)?.object;
  while (step != null) {
    const made = unwrapExpression(step);
    const callee = made?.type === "CallExpression" ? unwrapExpression(made.callee) : undefined;
    const source = READS_TABLE.test(getMemberPropertyName(callee) ?? "") ? made?.arguments?.[0] : undefined;
    if (source !== undefined) tables.push(context.sourceCode.getText(source));
    step = callee?.object;
  }
  return table === undefined || tables.length === 0 || tables.includes(table);
}

/** Whether something in this code makes the second of two writers wait, or fail. */
function holdsRow(within: AstNode | undefined, table: string | undefined, context: RuleContext): boolean {
  return someNode([within], (node) => {
    if (node.type === "TemplateElement") return HOLDS_IN_SQL.test(context.sourceCode.getText(node));
    if (node.type === "Literal") return HOLDS_IN_SQL.test(getStringValue(node) ?? "");
    if (node.type === "Property" && getPropertyName(node.key, node.computed) === "isolationLevel") {
      const level = isAstNode(node.value) ? resolveStaticString(node.value, context) : undefined;
      return !LETS_BOTH_WRITE.test(level ?? "");
    }
    return node.type === "CallExpression" && locksRow(node, table, context);
  });
}

/** `accounts` in `db.update(accounts).set(values)`. */
function writtenTable(call: AstNode, context: RuleContext): string | undefined {
  const update = unwrapExpression(unwrapExpression(call.callee)?.object);
  const table = isMethod(call, "set") && isMethod(update, "update") ? update?.arguments?.[0] : undefined;
  return table === undefined ? undefined : context.sourceCode.getText(table);
}

/** The new values of `db.update(table).set(values)`, `.onConflictDoUpdate({ set: values })` and `prisma.post.update({ where, data })`, also from a const. */
function writtenValues(call: AstNode, context: RuleContext): AstNode | undefined {
  if (
    !/^(?:onConflictDoUpdate|set|update|updateMany)$/.test(getMemberPropertyName(unwrapExpression(call.callee)) ?? "")
  )
    return undefined;
  const values = resolveConstExpr(call.arguments?.[0], context);
  if (values?.type !== "ObjectExpression") return undefined;
  const callee = unwrapExpression(call.callee);
  if (isMethod(call, "set")) return isMethod(unwrapExpression(callee?.object), "update") ? values : undefined;
  if (isMethod(call, "onConflictDoUpdate")) {
    const set = getObjectProperty(values, "set")?.value;
    const written = isAstNode(set) ? resolveConstExpr(set, context) : undefined;
    return written?.type === "ObjectExpression" ? written : undefined;
  }
  const data = isMethod(call, "update") || isMethod(call, "updateMany") ? getObjectProperty(values, "data") : undefined;
  return isAstNode(data?.value) ? resolveConstExpr(data.value, context) : undefined;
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
    return {
      CallExpression(node) {
        const values = writtenValues(node, context);
        if (values?.type !== "ObjectExpression") return;
        const within = enclosingFunction(enclosingFunction(node)) ?? enclosingFunction(node);
        for (const property of values.properties ?? []) {
          const old = property.type === "Property" ? readBefore(property, context) : undefined;
          if (old === undefined || isCompared(node, old, context) || isClaimed(rowOf(old, context), context)) continue;
          if (holdsRow(within, writtenTable(node, context), context)) continue;
          const column = getPropertyName(property.key) ?? "";
          context.report({
            node: property,
            messageId: "staleWrite",
            data: { old: context.sourceCode.getText(old), column },
          });
        }
      },
    };
  },
};
