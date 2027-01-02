import {
  closest,
  enclosingFunction,
  findVariable,
  FUNCTION_TYPES,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  isAstNode,
  isNullishOrEmpty,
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
  type ScopeVariable,
} from "../ast.ts";
import { leaves } from "../origin.ts";

const STEPS = new Set(["*", "+", "-", "/"]);
/** SQL with which the database holds the row, or refuses the second of two writers. */
const HOLDS_IN_SQL =
  /\bFOR\s+(?:NO\s+KEY\s+)?UPDATE\b|\bSERIALIZABLE\b|\bREPEATABLE\s+READ\b|\bpg_(?:try_)?advisory_(?:xact_)?lock\b/i;
/** The levels that refuse the second of two writers: `"repeatable read"` of Drizzle, `"RepeatableRead"` of Prisma. */
const STRICT_LEVEL = /^(?:repeatable[ _]?read|serializable|snapshot)$/i;
/** Helpers that run one piece of work after the other: `withLock(key, work)`, `mutex.runExclusive(work)`. */
const RUNS_ALONE =
  /^(?:(?:runW|w)ith(?!(?:No|Pointer|Screen|Scroll|Wake)Lock$)(?:[A-Z]\w*)?(?:Locks?|Mutex|Redlock)|runExclusive|serializable)$/;
/** What `redlock.using(keys, ttl, work)` and `lock.acquire(key)` are called on. A `wakeLock` keeps a screen on. */
const LOCK = /^(?!(?:pointer|screen|scroll|wake)Lock$)(?:locks?|mutex|redlock|[a-z]\w*(?:Lock|Mutex|Redlock))$/;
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

/** Where the row of `row.balance` was read, also when `const { balance } = row` took it out of there. */
function readOf(old: AstNode, context: RuleContext, seen = new Set<ScopeVariable>()): AstNode {
  let root = old;
  while (root.type === "MemberExpression" && root.object != null) root = root.object;
  const variable = findVariable(root, context);
  if (variable === undefined || seen.has(variable)) return old;
  seen.add(variable);
  // `let row; row = await load();`
  const written = variable.references.findLast(
    (ref) => ref.isWrite?.() === true && ref.identifier.range[0] < old.range[0],
  );
  const isHolder = ({ type }: AstNode): boolean => type === "AssignmentExpression" || type === "VariableDeclarator";
  const read = closest(written?.identifier, isHolder) ?? variable.defs?.[0]?.node ?? old;
  const from = unwrapExpression(read.type === "AssignmentExpression" ? read.right : read.init);
  return from?.type === "Identifier" || from?.type === "MemberExpression" ? readOf(from, context, seen) : read;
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

/** `accounts` in `db.select().from(accounts).where(mine)`, for the call at its end. */
function tablesRead(call: AstNode, context: RuleContext): readonly string[] {
  const tables: string[] = [];
  let step = unwrapExpression(call.callee)?.object;
  while (step != null) {
    const made = unwrapExpression(step);
    const callee = made?.type === "CallExpression" ? unwrapExpression(made.callee) : undefined;
    const source = READS_TABLE.test(getMemberPropertyName(callee) ?? "") ? made?.arguments?.[0] : undefined;
    if (source !== undefined) tables.push(context.sourceCode.getText(source));
    step = callee?.object;
  }
  return tables;
}

/** `db.select().from(accounts).for("update")`, unless the query it ends reads other tables than `table`. */
function locksRow(call: AstNode, table: string | undefined, context: RuleContext): boolean {
  const isDrizzle = isMethod(call, "for") && /^(?:no key )?update$/i.test(getStringValue(call.arguments?.[0]) ?? "");
  if (!isDrizzle && !isMethod(call, "forUpdate") && !isMethod(call, "forNoKeyUpdate")) return false;
  const tables = tablesRead(call, context);
  return table === undefined || tables.length === 0 || tables.includes(table);
}

/** `isolationLevel: "Serializable"`. */
function asksStrict(node: AstNode, context: RuleContext): boolean {
  if (node.type !== "Property" || getPropertyName(node.key, node.computed) !== "isolationLevel") return false;
  const level = isAstNode(node.value) ? (resolveStaticString(node.value, context) ?? nameOf(node.value)) : undefined;
  return STRICT_LEVEL.test(level ?? "");
}

function isInside(node: AstNode, outer: AstNode): boolean {
  return node.range[0] >= outer.range[0] && node.range[1] <= outer.range[1];
}

/** `lock.acquire(key)`, with the work as an argument too, and `redlock.using(keys, ttl, work)`. */
function takesLock(call: AstNode): boolean {
  const isTaking = isMethod(call, "acquire") || isMethod(call, "using");
  return isTaking && LOCK.test(nameOf(unwrapExpression(call.callee)?.object) ?? "");
}

/** Whether `read` and `write` stand in one function that a lock runs, or a transaction with strict options. */
function runsAlone(write: AstNode, read: AstNode, context: RuleContext): boolean {
  const work = closest(write, (node) => {
    const call = node.parent;
    if (!FUNCTION_TYPES.has(node.type) || call?.type !== "CallExpression" || call.callee === node) return false;
    const isStrict = (call.arguments ?? []).some((option) =>
      (resolveConstExpr(option, context)?.properties ?? []).some((property) => asksStrict(property, context)),
    );
    return isInside(read, node) && (isStrict || takesLock(call) || RUNS_ALONE.test(nameOf(call.callee) ?? ""));
  });
  return work !== undefined;
}

/** `await lock.acquire(key)` in the function of the read, and before it. With its work as an argument, it ends with that work. */
function isLockedBefore(read: AstNode, call: AstNode): boolean {
  const own = enclosingFunction(call);
  const runsWork = (call.arguments ?? []).some(({ type }) => FUNCTION_TYPES.has(type));
  const isFirst = call.range[1] <= read.range[0] && own !== undefined && isInside(read, own);
  return isFirst && !runsWork && isMethod(call, "acquire") && takesLock(call);
}

/** Whether something in this code makes the second of two writers wait, or fail. */
function holdsRow(
  within: AstNode | undefined,
  read: AstNode,
  table: string | undefined,
  context: RuleContext,
): boolean {
  return someNode([within], (node) => {
    if (node.type === "TemplateElement") return HOLDS_IN_SQL.test(context.sourceCode.getText(node));
    if (node.type === "Literal") return HOLDS_IN_SQL.test(getStringValue(node) ?? "");
    if (node.type === "Property") return asksStrict(node, context);
    if (node.type !== "CallExpression") return false;
    return locksRow(node, table, context) || isLockedBefore(read, node);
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

/** What says that a one-time thing is gone: `usedAt`, `isRedeemed`, `consumed_at`. */
const SPENT = /^(?:is_?)?(?:accepted|claimed|consumed|redeemed|used)(?:_?at)?$/i;
/** What picks one row, or the rows of one owner, and says nothing about their state. */
const ROW_KEY =
  /^(?:code|hash|id|key|token|uuid)$|(?:_(?:code|hash|id|key|token|uuid)|[a-z\d](?:Code|Hash|Id|Key|Token|Uuid))$/;

/** The second of two does nothing more than the first. */
const REPEATABLE = /^(?:onConflictDo(?:Nothing|Update)|upsert)$/;

/** `null`, `false`, `{ equals: null }` and `{ isNull: true }`. */
function isUnused(value: AstNode | undefined): boolean {
  const target = unwrapExpression(value);
  if (target?.type === "Literal") return target.value === null || target.value === false;
  const [only, ...others] = target?.type === "ObjectExpression" ? (target.properties ?? []) : [];
  const key = others.length > 0 ? undefined : getPropertyName(only?.key);
  const asked = isAstNode(only?.value) ? unwrapExpression(only.value) : undefined;
  return (key === "equals" && isUnused(asked)) || (key === "isNull" && asked?.value === true);
}

/** `{ usedAt: null }`, `isNull(codes.usedAt)`, `eq(codes.used, false)` and `not(codes.used)`, also inside an `and`. */
function asksUnused(where: AstNode | undefined, column: string, context: RuleContext): boolean {
  let asks = false;
  walkAst(resolveConstExpr(where, context), (node) => {
    if (node.type === "Property" && !asks) {
      const key = getPropertyName(node.key, Boolean(node.computed));
      asks = key === column && isAstNode(node.value) && isUnused(node.value);
      return key !== "OR" && key !== "NOT";
    }
    if (node.type !== "CallExpression" || asks) return !asks;
    const [asked, value] = node.arguments ?? [];
    const name = nameOf(node.callee);
    const isColumn = getMemberPropertyName(asked) === column;
    asks = isColumn && (name === "isNull" || name === "not" || (name === "eq" && isUnused(value)));
    return name !== "or" && name !== "not";
  });
  return asks;
}

/** `{ id: code.id }` and `and(eq(codes.id, code.id), eq(codes.userId, userId))`. */
function asksKeyOnly(where: AstNode | undefined, context: RuleContext): boolean {
  const asked = resolveConstExpr(where, context);
  if (asked?.type === "ObjectExpression") {
    const keys = (asked.properties ?? []).map(({ type, key, computed }) =>
      type === "Property" ? getPropertyName(key, Boolean(computed)) : undefined,
    );
    return keys.length > 0 && keys.every((key) => ROW_KEY.test(key ?? ""));
  }
  if (asked?.type !== "CallExpression") return false;
  const parts = asked.arguments ?? [];
  const name = nameOf(asked.callee);
  if (name === "and") return parts.length > 0 && parts.every((part) => asksKeyOnly(part, context));
  return name === "eq" && ROW_KEY.test(getMemberPropertyName(parts[0]) ?? "");
}

function optionOf(call: AstNode, name: string, context: RuleContext): AstNode | undefined {
  const value = getObjectProperty(resolveConstExpr(call.arguments?.[0], context), name)?.value;
  return isAstNode(value) ? value : undefined;
}

/** The condition of a write: of Prisma's `update({ where, data })`, or of the `.where(…)` after Drizzle's `.set(…)`. */
function writeCondition(call: AstNode, context: RuleContext): AstNode | undefined {
  if (!isMethod(call, "set")) return optionOf(call, "where", context);
  for (let step = call.parent; step?.type === "MemberExpression" || step?.type === "CallExpression"; step = step.parent)
    if (isMethod(step, "where")) return step.arguments?.[0];
  return undefined;
}

/** The condition of a look-up in `table`: of `recoveryCode.findFirst({ where })`, or of `select().from(codes).where(…)`. */
function lookupCondition(call: AstNode, table: string, context: RuleContext): AstNode | undefined {
  if (isMethod(call, "where")) return tablesRead(call, context).includes(table) ? call.arguments?.[0] : undefined;
  const callee = unwrapExpression(call.callee);
  if (!/^find(?:First|Many|Unique)(?:OrThrow)?$/.test(getMemberPropertyName(callee) ?? "")) return undefined;
  const where = optionOf(call, "where", context);
  // `db.query.codes.findFirst({ where: isNull(codesTable.usedAt) })`: the variable has another name than the query.
  const isNamed = someNode([where], ({ type, object }) => {
    return type === "MemberExpression" && getIdentifierName(object) === table;
  });
  return isNamed || nameOf(callee?.object) === table ? where : undefined;
}

/** The declaration or the assignment that this value goes into: `const code = rows[0]`, `for (const code of rows)`. */
function holderOf(node: AstNode): AstNode | undefined {
  const ends = /^(?:AssignmentExpression|VariableDeclarator)$|Statement$/;
  const holder = closest(node, ({ type }) => ends.test(type) || FUNCTION_TYPES.has(type));
  if (holder?.type === "VariableDeclarator") return holder;
  if (holder?.type === "AssignmentExpression") return holder.left?.type === "Identifier" ? holder : undefined;
  const isLoop = holder?.type === "ForOfStatement" && holder.right != null && isInside(node, holder.right);
  return isLoop ? holder.left?.declarations?.[0] : undefined;
}

/** What `holder` names, and what the code takes out of that later. */
function takenOut(holder: AstNode | undefined, context: RuleContext, rows = new Set<ScopeVariable>()): typeof rows {
  const left = holder?.type === "AssignmentExpression" ? holder.left : undefined;
  const assigned = left == null ? undefined : findVariable(left, context);
  const named = holder === undefined ? [] : context.sourceCode.getDeclaredVariables(holder);
  for (const variable of assigned === undefined ? named : [assigned]) {
    if (rows.has(variable)) continue;
    rows.add(variable);
    for (const { identifier } of variable.references) takenOut(holderOf(identifier), context, rows);
  }
  return rows;
}

const RESPONDS = /^(?:cookie|end|jsonp?|redirect|render|send(?:File|Status)?|setCookie)$/;

/** `res.json({ ok: true });` and `reply.code(201).send(row);`, each as a statement. `res.status(409).end();` refuses. */
function respondsWell(node: AstNode): boolean {
  if (node.parent?.type !== "ExpressionStatement" || !RESPONDS.test(nameOf(node.callee) ?? "")) return false;
  let on: AstNode | undefined = node;
  while (on?.type === "CallExpression") {
    const isStatus = /^(?:code|sendStatus|status)$/.test(nameOf(on.callee) ?? "");
    if (isStatus && Number(on.arguments?.[0]?.value) >= 400) return false;
    on = unwrapExpression(unwrapExpression(on.callee)?.object);
  }
  return /^(?:reply|res|response)$/.test(nameOf(on) ?? "");
}

/**
 * Whether the second request gets something too: the code does more than look at the row and mark it, or answers with a
 * value. An upload that is marked as used twice is as good as once, and so is a member that an `upsert` writes.
 */
function paysTwice(lookup: AstNode, write: AstNode, where: AstNode, context: RuleContext): boolean {
  const own = enclosingFunction(lookup);
  // `return db.invite.findMany(…)` leaves.
  const isLeft = closest(lookup, (node) => node === own || /Statement$/.test(node.type))?.type === "ReturnStatement";
  if (isLeft) return false;
  const holder = holderOf(lookup);
  const rows = takenOut(holder, context);
  const isRow = (node: AstNode): boolean => {
    const variable = node.type === "Identifier" ? findVariable(node, context) : undefined;
    return variable !== undefined && rows.has(variable);
  };
  // A loop over the rows works through a batch, unless it ends at the one that it marks.
  const loop = closest(write, ({ type, right }) => type === "ForOfStatement" && someNode([right], isRow));
  if (loop !== undefined) {
    return someNode([loop], ({ type, parent, range }) => {
      const isEnd = type === "BreakStatement" || type === "ReturnStatement";
      return isEnd && range[0] > write.range[1] && parent != null && isInside(write, parent);
    });
  }
  // `findMany({ where: { userId, usedAt: null } })`, and a write by `userId`: it marks all that one person has.
  const read = unwrapExpression(holder?.init);
  const isList = holder?.id?.type === "Identifier" && isMethod(lookup, "where") && read?.argument === lookup;
  if ((isList || isMethod(lookup, "findMany")) && !someNode([where], isRow)) return false;
  // A test, a `throw` and a branch that leaves only look at the row, or refuse the request.
  const isAside = (node: AstNode): boolean => {
    const aside = closest(node, (part) => {
      const { parent } = part;
      const isBranch = parent?.type === "IfStatement" && parent.consequent === part && !isInside(write, part);
      return part.type === "ThrowStatement" || parent?.test === part || (isBranch && leaves(part));
    });
    return aside !== undefined;
  };
  const isRepeatable = (node: AstNode): boolean =>
    closest(node, ({ type, callee }) => type === "CallExpression" && REPEATABLE.test(nameOf(callee) ?? "")) !==
    undefined;
  const isMore = (node: AstNode): boolean =>
    !isInside(node, write) && !isInside(node, where) && holderOf(node) === undefined && !isAside(node);
  const uses = [...rows]
    .flatMap(({ references }) => references)
    .filter((use) => use.init !== true && use.isWrite?.() !== true && isMore(use.identifier));
  if (uses.some(({ identifier }) => !isRepeatable(identifier))) return true;
  // `await openSession(userId)`, and a second write in `$transaction([…])`.
  const doesMore = someNode([own], (node) => {
    const isRun = node.type === "CallExpression" && /^(?:Array|Await)Expression$/.test(node.parent?.type ?? "");
    return isRun && node.range[0] > lookup.range[1] && !isInside(write, node) && isMore(node) && !isRepeatable(node);
  });
  const isInCatch = (node: AstNode): boolean =>
    closest(node, (part) => part.type === "CatchClause" && !isInside(write, part)) !== undefined;
  // `return true`, and not `return null`. A member that an `upsert` writes is all that there is to get.
  const answers = someNode([own], (node) => {
    const answer = node.type === "ReturnStatement" ? unwrapExpression(node.argument) : undefined;
    if (answer === undefined) {
      return node.range[0] > write.range[1] && respondsWell(node) && !isAside(node) && !isInCatch(node);
    }
    return node.range[1] > write.range[0] && !isUnused(answer) && !isNullishOrEmpty(answer);
  });
  return doesMore || (answers && uses.length === 0);
}

/**
 * The column of a one-time thing that `call` marks by its key alone, after the same function looked it up as unused. Two
 * requests at once both find it, and both spend it.
 */
function spentColumn(
  call: AstNode,
  values: AstNode,
  within: AstNode | undefined,
  context: RuleContext,
): string | undefined {
  const marked = (values.properties ?? []).flatMap(({ type, key, value }) => {
    const name = type === "Property" ? (getPropertyName(key) ?? "") : "";
    return SPENT.test(name) && isAstNode(value) && !isUnused(value) ? [name] : [];
  });
  const table = writtenTable(call, context) ?? nameOf(unwrapExpression(call.callee)?.object);
  const where = marked.length === 0 ? undefined : writeCondition(call, context);
  if (where === undefined || table === undefined || !asksKeyOnly(where, context)) return undefined;
  for (let fn = enclosingFunction(call); fn !== undefined; fn = enclosingFunction(fn)) {
    const own = fn;
    const column = marked.find((name) =>
      someNode([own], (node) => {
        if (node.type !== "CallExpression" || node.range[0] > call.range[0] || enclosingFunction(node) !== own)
          return false;
        return (
          asksUnused(lookupCondition(node, table, context), name, context) &&
          !runsAlone(call, node, context) &&
          !holdsRow(within, node, writtenTable(call, context), context) &&
          paysTwice(node, call, where, context)
        );
      }),
    );
    if (column !== undefined) return column;
  }
  return undefined;
}

export const noStaleWrite: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse an update that counts on a value read earlier (`{ balance: row.balance - amount }`): of two requests at once, one is lost. And refuse to look up a one-time thing as unused and then mark it by its ID alone: two requests at once both spend it. Let the database count, lock the row, or repeat the condition in `where`.",
    },
    messages: {
      staleWrite:
        "`{{old}}` was read before this write. Two requests at once read the same value, and one of the changes is lost. Let the database count (`{{column}}: sql`…`` with the column in it, or Prisma's `increment`), or lock the row first.",
      spentTwice:
        "This marks `{{column}}` by the key alone, after a look-up that found it unused. Two requests at once both find it, and both spend it. Put the condition in this `where` too (`{{column}}` is still unused), and go on only when a row changed.",
    },
    schema: [],
  },
  create(context) {
    return {
      CallExpression(node) {
        const values = writtenValues(node, context);
        if (values?.type !== "ObjectExpression") return;
        const within = enclosingFunction(enclosingFunction(node)) ?? enclosingFunction(node);
        const column = spentColumn(node, values, within, context);
        if (column !== undefined) context.report({ node, messageId: "spentTwice", data: { column } });
        for (const property of values.properties ?? []) {
          const old = property.type === "Property" ? readBefore(property, context) : undefined;
          if (old === undefined || isCompared(node, old, context) || isClaimed(rowOf(old, context), context)) continue;
          const read = readOf(old, context);
          if (runsAlone(node, read, context) || holdsRow(within, read, writtenTable(node, context), context)) continue;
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
