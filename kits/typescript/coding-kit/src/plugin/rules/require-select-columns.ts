import {
  bindingOf,
  calledFunction,
  definedHandler,
  enclosingFunction,
  findVariable,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  FUNCTION_TYPES,
  hasSpreadElement,
  hasUseServerDirective,
  isAstNode,
  isDrizzleSource,
  isTransparentWrapper,
  nameOf,
  resolveConstExpr,
  resolveStaticBoolean,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

interface RequireSelectColumnsOptions {
  /** Report each query that loads whole rows, also where this file doesn't show what becomes of them. */
  readonly strict?: boolean;
  /** Ask for the columns in the call itself, so a reader sees what the query loads. */
  readonly literalColumns?: boolean;
}

const SELECT_COLUMNS_ARG_INDEX = new Map<string, number>([
  ["select", 0],
  ["selectDistinct", 0],
  ["selectDistinctOn", 1],
]);

const RELATIONAL_FIND_METHODS = new Set(["findMany", "findFirst"]);

const DRIZZLE_HANDLE_NAME = /^(?:db|tx|trx|drizzle|database)$|(?:Db|Tx)$/;

function isDrizzleReceiver(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  if (target === undefined) return false;
  const name = target.type === "MemberExpression" ? getMemberPropertyName(target) : getIdentifierName(target);
  return name !== undefined && DRIZZLE_HANDLE_NAME.test(name);
}

/** Methods whose first argument is a table that the query reads. */
const READS_TABLE = new Set(["from", "leftJoin", "innerJoin", "rightJoin", "fullJoin", "crossJoin"]);
/** What comes after a query: `.then(…)` and `.pipe(…)` get its rows, and `.as("recent")` and `.toSQL()` give none. */
const AFTER_QUERY = new Set(["as", "getSQL", "pipe", "then", "toSQL"]);
/** What takes a query, or makes one of it, and reads none of its rows: `exists(query)` and `db.$with("recent").as(query)`. */
const READS_NO_ROWS = new Set(["as", "exists", "getSQL", "notExists", "toSQL"]);
/** Methods that run a query on SQLite and hand back its rows, so `.map(…)` after them reads the rows. */
const GIVES_ROWS = new Set(["all", "get", "sync"]);

/** `.where` in `db.select().from(t).where(…)`, and not `.then`, nor `.map` after `.all()`. */
function isNextStep(member: AstNode, chain: AstNode): boolean {
  if (member.type !== "MemberExpression" || member.object !== chain) return false;
  if (chain.type === "CallExpression" && GIVES_ROWS.has(nameOf(chain.callee) ?? "")) return false;
  return !AFTER_QUERY.has(getMemberPropertyName(member) ?? "");
}

/** The outermost call of the chain a query starts: all of `db.select().from(t).where(…)`. */
function wholeChain(node: AstNode, onCall?: (method: string | undefined, call: AstNode) => void): AstNode {
  let chain = node;
  let current = node.parent;
  while (current !== null && current !== undefined) {
    if (current.type === "CallExpression" && current.callee === chain) {
      onCall?.(getMemberPropertyName(unwrapExpression(current.callee)), current);
    } else if (!isTransparentWrapper(current) && !isNextStep(current, chain)) {
      break;
    }
    chain = current;
    current = current.parent;
  }
  return chain;
}

/** Whether a query is only a part of another one, or its text. */
function givesNoRows(query: AstNode): boolean {
  const { parent } = query;
  const user = parent?.type === "CallExpression" && parent.callee !== query ? parent.callee : parent;
  return READS_NO_ROWS.has(nameOf(user) ?? "");
}

/** The tables a `.select()` reads, from `.from(t)` and the joins after it, or undefined when it has no `.from()`. */
function selectSources(node: AstNode): readonly AstNode[] | undefined {
  const sources: AstNode[] = [];
  const methods: (string | undefined)[] = [];
  wholeChain(node, (method, call) => {
    methods.push(method);
    const source = call.arguments?.[0];
    if (source !== undefined && READS_TABLE.has(method ?? "")) sources.push(source);
  });
  return methods.includes("from") ? sources : undefined;
}

/** A subquery or CTE, `query.as("sq")` or `db.$with("sq").as(query)`: its own `.select()` names the columns. */
function isSubquery(source: AstNode, context: RuleContext): boolean {
  const target = resolveConstExpr(source, context);
  const callee = target?.type === "CallExpression" ? unwrapExpression(target.callee) : undefined;
  return callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "as";
}

/** The tables among what a query reads, as the code writes them. */
function tablesOf(sources: readonly AstNode[], context: RuleContext): Set<string> {
  const tables = sources.filter((source) => !isSubquery(source, context));
  return new Set(tables.map((table) => context.sourceCode.getText(unwrapExpression(table))));
}

/** `recent` in `db.with(recent).select()`: a CTE, also when another file has its query. */
function ctesOf(select: AstNode): readonly AstNode[] {
  const before = unwrapExpression(unwrapExpression(select.callee)?.object);
  const isWith = before?.type === "CallExpression" && nameOf(before.callee) === "with";
  return isWith ? (before.arguments ?? []) : [];
}

/** `getTableColumns(users)`, also in a const, and not `getColumns(recent)` of a subquery. */
function isTableColumns(node: AstNode | undefined, context: RuleContext): boolean {
  const made = resolveConstExpr(node, context);
  const name = made?.type === "CallExpression" ? nameOf(made.callee) : undefined;
  const source = made?.arguments?.[0];
  return (
    (name === "getTableColumns" || name === "getColumns") && (source === undefined || !isSubquery(source, context))
  );
}

type WholeTable = "flat" | "nested" | undefined;

/**
 * Whether the columns hold every column of a table: `flat`, as in `{ ...getTableColumns(users) }`, or `nested` under a
 * name, as in `{ by: { user: users } }`. It follows a spread and a const to what this file has. `depth` ends a const
 * that spreads itself.
 */
function wholeTableIn(node: unknown, tables: ReadonlySet<string>, context: RuleContext, depth = 8): WholeTable {
  const given = isAstNode(node) ? unwrapExpression(node) : undefined;
  if (given === undefined || depth === 0) return undefined;
  if (tables.has(context.sourceCode.getText(given)) || isTableColumns(given, context)) return "flat";
  const inside = (part: unknown): WholeTable => wholeTableIn(part, tables, context, depth - 1);
  const value = resolveConstExpr(given, context);
  if (value !== given) return inside(value);
  const parts =
    given.type === "ConditionalExpression"
      ? [inside(given.consequent), inside(given.alternate)]
      : given.type === "LogicalExpression"
        ? [inside(given.left), inside(given.right)]
        : (given.properties ?? []).map((prop) =>
            prop.type === "SpreadElement" ? inside(prop.argument) : inside(prop.value) && "nested",
          );
  return parts.includes("nested") ? "nested" : parts.find((part) => part !== undefined);
}

const DRIZZLE_WRITE_METHODS = new Set(["insert", "update", "delete"]);

interface WriteChain {
  readonly fromWrite: boolean;
  readonly hasDrizzleHandle: boolean;
  /** `users` and `visits` in `db.update(users).set(row).from(visits)`. */
  readonly sources: readonly AstNode[];
}

/** The write that a `.returning()` ends. */
function writeChain(node: AstNode): WriteChain {
  let current: AstNode | undefined = unwrapExpression(node.callee);
  let fromWrite = false;
  let hasDrizzleHandle = false;
  const sources: AstNode[] = [];
  while (current?.type === "MemberExpression" || current?.type === "CallExpression") {
    if (current.type === "MemberExpression") {
      current = unwrapExpression(current.object);
      continue;
    }
    const callee: AstNode | undefined = unwrapExpression(current.callee);
    const method = getMemberPropertyName(callee) ?? "";
    const isWrite = DRIZZLE_WRITE_METHODS.has(method);
    if (isWrite) {
      fromWrite = true;
      if (isDrizzleReceiver(callee?.object)) hasDrizzleHandle = true;
    }
    const source = current.arguments?.[0];
    if (source !== undefined && (isWrite || READS_TABLE.has(method))) sources.push(source);
    current = callee;
  }
  return { fromWrite, hasDrizzleHandle, sources };
}

/**
 * What the code does with the rows: the columns it reads, a response that carries them whole, a function that returns
 * them whole to other files, or something that this file doesn't show.
 */
type RowUse = ReadonlySet<string> | "answered" | "returned" | undefined;

interface Reading {
  readonly context: RuleContext;
  /** The functions whose callers were looked at: two can call each other. */
  readonly seen: Set<AstNode>;
  /** Asks only what becomes of the whole list: `rows[0]` goes out as one row. */
  readonly isOfList?: boolean;
}

const NOTHING_READ: RowUse = new Set<string>();
const EQUALITY = new Set(["===", "!==", "==", "!="]);
/** Methods that hand each row to a callback. The rows go no further than the callback in all but `KEEPS_ROWS`. */
const PER_ROW = new Set(["map", "forEach", "some", "every", "flatMap", "filter", "find"]);
const KEEPS_ROWS = new Map([
  ["filter", true],
  ["find", false],
]);
/** More columns than this read by name is close to the whole row. */
const FEW_COLUMNS = 5;

/** Rows that go out whole do so whatever else reads them. */
function joinUses(uses: readonly RowUse[]): RowUse {
  if (uses.includes("answered")) return "answered";
  if (uses.includes("returned")) return "returned";
  if (uses.includes(undefined)) return undefined;
  return new Set(uses.flatMap((use) => (typeof use === "object" ? [...use] : [])));
}

/** `if (row)`, `!row`, `row ? a : b`, `row === undefined`: asks whether there is a row. */
function onlyAsksForRow(node: AstNode, parent: AstNode): boolean {
  if (parent.type === "UnaryExpression") return parent.operator === "!";
  if (parent.type === "IfStatement" || parent.type === "ConditionalExpression") return parent.test === node;
  if (parent.type === "LogicalExpression") return parent.operator === "&&" && parent.left === node;
  return parent.type === "BinaryExpression" && EQUALITY.has(parent.operator ?? "");
}

/** What a row stays whole in: `{ row }`, `[row]`, `{ ...row }`, `row ?? null` and `row ? row : null`. */
const HOLDS_ROW = new Set([
  "ArrayExpression",
  "ConditionalExpression",
  "LogicalExpression",
  "ObjectExpression",
  "Property",
  "SpreadElement",
]);
/** Those that give the row itself, and nothing around it. */
const KEEPS_VALUE = new Set(["ConditionalExpression", "LogicalExpression"]);
/** What holds a function until it is exported: `export const users = { list: () => … }`. */
const HOLDS_FUNCTION = new Set([
  "ClassBody",
  "ClassDeclaration",
  "MethodDefinition",
  "ObjectExpression",
  "Property",
  "PropertyDefinition",
  "VariableDeclaration",
  "VariableDeclarator",
]);
/** Calls that give what their callback returns: `db.transaction(async (tx) => …)` and `query.then((rows) => …)`. */
const GIVES_RESULT = new Set(["then", "transaction"]);
/** What takes a function and sends its result to the client: a server function's `.handler()`, a tRPC procedure's rest. */
const SENDS_RESULT = new Set(["handler", "mutation", "query"]);
/** A route's functions, by property or by export, whose result the router sends to the page. */
const ROUTE_DATA = new Set(["action", "loader"]);

/** Whether the client gets what this function returns. */
function answersClient(fn: AstNode, context: RuleContext): boolean {
  if (isAstNode(fn.body) && hasUseServerDirective(getBlockStatements(fn.body))) return true;
  const holder = fn.parent;
  // With `response` in its options, Hono's `defineHandler` sends only the fields that the schema names.
  const defined = definedHandler(fn, context);
  if (defined !== undefined) return getObjectProperty(defined.options, "response") === undefined;
  if (holder?.type === "CallExpression" && holder.arguments?.[0] === fn) {
    return SENDS_RESULT.has(getMemberPropertyName(unwrapExpression(holder.callee)) ?? "");
  }
  if (holder?.type === "Property") return ROUTE_DATA.has(getPropertyName(holder.key, holder.computed === true) ?? "");
  const exported = holder?.type === "VariableDeclarator" ? holder.parent?.parent : holder;
  if (exported?.type !== "ExportNamedDeclaration") return false;
  const name = getIdentifierName(holder?.type === "VariableDeclarator" ? holder.id : fn.id);
  return ROUTE_DATA.has(name ?? "") || hasUseServerDirective(getBlockStatements(exported.parent));
}

/** `#load()`, `private load()` and `protected load()`: no other file calls it. */
function isPrivateMember({ key, accessibility }: AstNode): boolean {
  return key?.type === "PrivateIdentifier" || accessibility === "private" || accessibility === "protected";
}

/**
 * Whether another file can call this function, or the one that this name stands for: it is exported, by itself, in an
 * object, as a method of a class, or in what an exported function returns.
 */
function leavesFile(fn: AstNode): boolean {
  let parent = fn.parent;
  while (parent != null && (HOLDS_FUNCTION.has(parent.type) || isTransparentWrapper(parent))) {
    if (isPrivateMember(parent)) return false;
    parent = parent.parent;
  }
  // `export const createUsers = (db) => ({ list: () => … })`.
  const factory = parent?.type === "ReturnStatement" ? enclosingFunction(parent) : parent;
  if (factory != null && FUNCTION_TYPES.has(factory.type)) return leavesFile(factory);
  return parent?.type.startsWith("Export") === true;
}

/** Names of helpers that run a query and give back its rows. The docs page lists them too. */
const RUNNERS = new Set([
  "dbQuery",
  "measureQuery",
  "runQuery",
  "timedQuery",
  "withRetry",
  "withSpan",
  "withTimeout",
  "withTrace",
]);

/** `withRetry`, and `withRetryOnPrimary` that says where. */
const RETRIES = /^withRetry/;
/** What puts something around the rows, and leaves them as they are: `c.json(paginate(rows, 20))`. */
const WRAPS_ROWS = /^(?:envelope|ok|success|paginated?|to_?page|with_?(?:meta|pagination))$/i;

/** `"users.list"`, `3` and `{ retries: 3 }`. Anything else that a helper gets may map the rows, such as `toView`. */
function isPlainValue(node: AstNode, context: RuleContext, depth = 4): boolean {
  const value = resolveConstExpr(node, context);
  if (value?.type === "Literal" || value?.type === "TemplateLiteral") return true;
  if (value?.type !== "ObjectExpression" || depth === 0) return false;
  return (value.properties ?? []).every(
    (prop) => isAstNode(prop.value) && isPlainValue(prop.value, context, depth - 1),
  );
}

/** Whether `fn` returns this value: in place, awaited, under a name, or as the result of a transaction in it. */
function isReturnedBy(fn: AstNode, value: AstNode, context: RuleContext, depth = 6): boolean {
  let node = value;
  let { parent } = value;
  while (parent != null && (parent.type === "AwaitExpression" || isTransparentWrapper(parent))) {
    node = parent;
    ({ parent } = parent);
  }
  if (parent?.type === "ReturnStatement" || (parent?.type === "ArrowFunctionExpression" && parent.body === node)) {
    const returning = enclosingFunction(node);
    const call = returning?.parent;
    if (returning === fn) return true;
    return call?.type === "CallExpression" && GIVES_RESULT.has(nameOf(call.callee) ?? "") && depth > 0
      ? isReturnedBy(fn, call, context, depth - 1)
      : false;
  }
  const uses =
    parent?.type === "VariableDeclarator" ? findVariable(parent.id ?? parent, context)?.references : undefined;
  if (uses === undefined || depth === 0) return false;
  return uses.some(({ identifier, init }) => init !== true && isReturnedBy(fn, identifier, context, depth - 1));
}

/** Whether a helper of this file gives what its callback returns: `async (run) => { try { return await run(); } … }`. */
function givesBack(helper: AstNode, callback: AstNode | undefined, context: RuleContext): boolean {
  const uses = callback === undefined ? undefined : findVariable(callback, context)?.references;
  return (uses ?? []).some(({ identifier }) => {
    const call = identifier.parent;
    return call?.type === "CallExpression" && call.callee === identifier && isReturnedBy(helper, call, context);
  });
}

/** What becomes of the rows that a callback returns to a call: `runQuery(() => db.select().from(users))`. */
function useOfCall(call: AstNode, callback: AstNode, many: boolean, reading: Reading): RowUse {
  const name = nameOf(call.callee) ?? "";
  if (GIVES_RESULT.has(name)) return useOf(call, many, reading);
  const helper = calledFunction(call, reading.context);
  if (helper !== undefined) {
    const param = helper.params?.[call.arguments?.indexOf(callback) ?? -1];
    return givesBack(helper, param, reading.context) ? useOf(call, many, reading) : undefined;
  }
  const isRunner =
    (RUNNERS.has(name) || RETRIES.test(name)) &&
    call.arguments?.every((arg) => arg === callback || isPlainValue(arg, reading.context));
  const use = isRunner === true ? useOf(call, many, reading) : undefined;
  // It may put something around the rows, such as `{ data, error }`, so what is read here is no column.
  return typeof use === "object" ? undefined : use;
}

function answered(many: boolean, { isOfList = false }: Reading): RowUse {
  return many || !isOfList ? "answered" : undefined;
}

/** What the callers of a function do with the rows that it returns. */
function useOfResult(fn: AstNode, many: boolean, reading: Reading): RowUse {
  if (answersClient(fn, reading.context)) return answered(many, reading);
  if (leavesFile(fn)) return "returned";
  if (reading.seen.has(fn)) return NOTHING_READ;
  reading.seen.add(fn);
  const holder = fn.parent;
  if (holder?.type === "CallExpression") return useOfCall(holder, fn, many, reading);
  const name = bindingOf(fn);
  const uses = name === undefined ? undefined : findVariable(name, reading.context)?.references;
  if (uses === undefined) return undefined;
  const callers = uses.filter(({ init }) => init !== true).map(({ identifier }) => identifier);
  if (callers.length === 0) return "returned";
  return joinUses(
    callers.map((caller) => {
      const { parent } = caller;
      if (parent?.type === "CallExpression" && parent.callee === caller) return useOf(parent, many, reading);
      return leavesFile(caller) ? "returned" : undefined;
    }),
  );
}

/** What becomes of a value that stays whole: sent to the client, by `c.json(…)` or by a function it calls, or returned. */
function useOfWhole(node: AstNode, many: boolean, reading: Reading): RowUse {
  let value = node;
  let parent = node.parent;
  let isBare = true;
  while (parent != null && (HOLDS_ROW.has(parent.type) || isTransparentWrapper(parent))) {
    isBare &&= KEEPS_VALUE.has(parent.type) || isTransparentWrapper(parent);
    value = parent;
    parent = parent.parent;
  }
  if (parent?.type === "ReturnStatement" || parent?.type === "ArrowFunctionExpression") {
    const fn = enclosingFunction(value);
    const use = fn === undefined ? undefined : useOfResult(fn, many, reading);
    // The callers of `() => ({ user })` read `user`, which is no column.
    return typeof use === "object" && !isBare ? undefined : use;
  }
  if (parent?.type !== "CallExpression" || parent.arguments?.[0] !== value) return undefined;
  const callee = unwrapExpression(parent.callee);
  if (callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "json") return answered(many, reading);
  if (!WRAPS_ROWS.test(nameOf(callee) ?? "")) return undefined;
  const use = useOf(parent, many, reading);
  // `paginate(rows, 20).total` reads no column.
  return typeof use === "object" ? undefined : use;
}

/** What `row.name`, `rows[0]`, `rows.length`, `rows.map(…)` and `query.then(…)` do with the value before the dot. */
function useOfMember(member: AstNode, many: boolean, reading: Reading): RowUse {
  const method = member.computed === true ? undefined : getMemberPropertyName(member);
  const call = member.parent;
  if (call?.type === "CallExpression" && call.callee === member) {
    if (method === "then") return useOfName(unwrapExpression(call.arguments?.[0])?.params?.[0], many, reading);
    if (method === "catch" || method === "finally") return useOf(call, many, reading);
    if (method === "pipe") return undefined;
  }
  if (!many) return method === undefined ? undefined : new Set([method]);
  if (member.computed === true) return useOf(member, false, reading);
  if (method === "length") return NOTHING_READ;
  if (method === undefined || call?.type !== "CallExpression" || call.callee !== member) return undefined;
  if (method === "slice") return useOf(call, true, reading);
  if (!PER_ROW.has(method)) return undefined;
  const inCallback = useOfName(unwrapExpression(call.arguments?.[0])?.params?.[0], false, reading);
  const keeps = KEEPS_ROWS.get(method);
  return keeps === undefined ? inCallback : joinUses([inCallback, useOf(call, keeps, reading)]);
}

/** What the code does with a value: `many` is true for a list of rows and false for one row. */
function useOf(node: AstNode, many: boolean, reading: Reading): RowUse {
  const parent = node.parent;
  if (parent === null || parent === undefined) return undefined;
  if (isTransparentWrapper(parent) || parent.type === "AwaitExpression") return useOf(parent, many, reading);
  if (parent.type === "ExpressionStatement") return NOTHING_READ;
  if (parent.type === "VariableDeclarator" && parent.init === node) return useOfName(parent.id, many, reading);
  if (parent.type === "ForOfStatement" && parent.right === node && many) {
    const left = isAstNode(parent.left) ? parent.left : undefined;
    return useOfName(left?.declarations?.[0]?.id, false, reading);
  }
  if (onlyAsksForRow(node, parent)) return NOTHING_READ;
  if (parent.type === "MemberExpression" && parent.object === node) return useOfMember(parent, many, reading);
  return useOfWhole(node, many, reading);
}

/** What the code does with the name, or the pattern, that a value is stored under. */
function useOfName(name: AstNode | null | undefined, many: boolean, reading: Reading): RowUse {
  if (name?.type === "ArrayPattern" && many) {
    return joinUses((name.elements ?? []).map((row) => (row === null ? NOTHING_READ : useOfName(row, false, reading))));
  }
  if (name?.type === "ObjectPattern" && !many) {
    const columns = (name.properties ?? []).map((prop) =>
      prop.type === "Property" ? getPropertyName(prop.key, prop.computed === true) : undefined,
    );
    return columns.every((column) => column !== undefined) ? new Set(columns) : undefined;
  }
  const isExported = name?.parent?.parent?.parent?.type === "ExportNamedDeclaration";
  if (name?.type !== "Identifier" || isExported) return undefined;
  const reads = findVariable(name, reading.context)?.references.filter((ref) => ref.identifier !== name);
  return reads === undefined ? undefined : joinUses(reads.map((ref) => useOf(ref.identifier, many, reading)));
}

/** Whether the options of a relational query leave out `columns`, or only drop some: `{ password: false }` keeps new ones. */
function loadsWholeRow(opts: AstNode, context: RuleContext): boolean {
  const value = getObjectProperty(opts, "columns")?.value;
  const picks = isAstNode(value) ? (unwrapExpression(value)?.properties ?? []).map((prop) => prop.value) : [];
  const dropsOnly = picks.every((pick) => isAstNode(pick) && resolveStaticBoolean(pick, context) === false);
  return value === undefined || (picks.length > 0 && dropsOnly);
}

/** `author: true` in `with`, at any depth. A join table that has only a `with` of its own leads to the next one. */
function wholeRelation(opts: AstNode, context: RuleContext): AstNode | undefined {
  const relations = getObjectProperty(opts, "with")?.value;
  for (const relation of isAstNode(relations) ? (unwrapExpression(relations)?.properties ?? []) : []) {
    const value = isAstNode(relation.value) ? unwrapExpression(relation.value) : undefined;
    if (value?.type !== "ObjectExpression") {
      if (resolveStaticBoolean(value, context) === true) return relation;
      continue;
    }
    const given = value.properties ?? [];
    const onlyLeads = given.length > 0 && given.every((prop) => getPropertyName(prop.key) === "with");
    if (!onlyLeads && loadsWholeRow(value, context)) return relation;
    const inner = wholeRelation(value, context);
    if (inner !== undefined) return inner;
  }
  return undefined;
}

/** The first part of the columns that another place holds: `columns`, `{ ...columns }` and `{ user: userColumns }`. */
function unwrittenColumns(columns: AstNode, context: RuleContext): AstNode | undefined {
  const written = unwrapExpression(columns);
  if (written?.type !== "ObjectExpression") return columns;
  for (const prop of written.properties ?? []) {
    if (prop.type === "SpreadElement") return prop;
    const value = isAstNode(prop.value) ? unwrapExpression(prop.value) : undefined;
    // `{ total }` can be one column. Only a group of them has a list of its own.
    const isGroup = resolveConstExpr(value, context)?.type === "ObjectExpression";
    const inside = isGroup && value !== undefined ? unwrittenColumns(value, context) : undefined;
    if (inside !== undefined) return inside;
  }
  return undefined;
}

/** Steps that leave some rows out, or that another place can add to. */
const NARROWS = new Set(["$dynamic", "fetch", "groupBy", "having", "limit", "where"]);
/** They make one row of all of them: `count()`, and `count(*)` in SQL. */
const AGGREGATES = /^(?:avg|count|max|min|sum)(?:Distinct)?$/;
const AGGREGATES_IN_SQL = /\b(?:avg|bool_and|bool_or|count|exists|max|min|sum)\s*\(/i;

function isAggregate(column: unknown, context: RuleContext): boolean {
  const value = isAstNode(column) ? resolveConstExpr(column, context) : undefined;
  let made = value;
  // ``sql<number>`count(*)`.mapWith(Number)`` and `count().as("total")`.
  while (made?.type === "CallExpression") {
    const callee = unwrapExpression(made.callee);
    if (AGGREGATES.test(nameOf(callee) ?? "")) return true;
    made = unwrapExpression(callee?.object);
  }
  return (
    made?.type === "TaggedTemplateExpression" &&
    (made.quasi?.quasis ?? []).some(({ value: { raw } }) => AGGREGATES_IN_SQL.test(raw))
  );
}

/** Whether `db.select({ id: users.id }).from(users)` gives every row that the table has, however many there are. */
function readsWholeTable(select: AstNode, columns: AstNode | undefined, context: RuleContext): boolean {
  const sources = selectSources(select) ?? [];
  const steps: string[] = [];
  wholeChain(select, (method) => steps.push(method ?? ""));
  return (
    sources.length > 0 &&
    ctesOf(select).length === 0 &&
    !steps.some((step) => NARROWS.has(step)) &&
    !sources.some((source) => isSubquery(source, context)) &&
    !(resolveConstExpr(columns, context)?.properties ?? []).some(({ value }) => isAggregate(value, context))
  );
}

/** Whether nothing in the options of a `findMany` says which rows, or how many. */
function findsWholeTable(opts: AstNode | undefined): boolean {
  return (
    opts === undefined ||
    (!hasSpreadElement(opts) && ["limit", "where"].every((name) => getObjectProperty(opts, name) === undefined))
  );
}

export const requireSelectColumns: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a Drizzle query that loads whole rows when the code around it reads only a few columns, only checks that a row exists, returns the rows to other files as they are, or sends them to a client, and a list of every row of a table that goes to a client: in a response, or as the result of a server function, a tRPC procedure, a loader or an action.",
    },
    messages: {
      fewColumns:
        "`.{{name}}()` loads every column of the row, and this code reads only {{columns}}. Name those columns in the query.",
      noColumns:
        "`.{{name}}()` loads every column of the row, and this code reads none of them. Ask for one column, or drop `.returning()` when nothing checks the result.",
      answered:
        "`.{{name}}()` sends every column of the row to the client, and each column added later too. Name the columns that the client needs in the query.",
      returned:
        "`.{{name}}()` loads every column of the row, and this function returns them all, so each caller gets every column, and each column added later too. Name the columns that the callers need in the query.",
      unbounded:
        "`.{{name}}()` sends every row of the table to the client, and the table only grows. Add a `limit`, and a page or a cursor for the rest.",
      relation:
        "The relation `{{name}}` loads every column of its table, each column added later too, and this code hands them all on. Name the ones that are needed: `{{name}}: { columns: { id: true } }`.",
      literalColumns:
        "The columns of `.{{name}}()` are written elsewhere, so this query shows nothing of what it loads, and gains what is added there. Write them in the call: `.{{name}}({ id: users.id })`.",
      wholeRow:
        "`.{{name}}()` loads every column of the row, and each column added later too. Name the columns in the query.",
    },
    schema: [
      {
        type: "object",
        properties: { strict: { type: "boolean" }, literalColumns: { type: "boolean" } },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const { strict: isStrict = false, literalColumns = false } = (context.options?.[0] ??
      {}) as RequireSelectColumnsOptions;
    let usesDrizzle = false;

    const check = (node: AstNode, name: string, many: boolean, nested: boolean): void => {
      const query = wholeChain(node);
      const use = useOf(query, many, { context, seen: new Set() });
      if (use === "answered" || use === "returned") {
        context.report({ node, messageId: use, data: { name } });
      } else if (use?.size === 0) {
        context.report({ node, messageId: "noColumns", data: { name } });
      } else if (use !== undefined && !nested && use.size <= FEW_COLUMNS) {
        const columns = [...use].map((column) => `\`${column}\``).join(", ");
        context.report({ node, messageId: "fewColumns", data: { name, columns } });
      } else if (isStrict && !givesNoRows(query)) {
        context.report({ node, messageId: "wholeRow", data: { name } });
      }
    };

    /** A list of every row that goes to a client, when the columns themselves are fine. */
    const checkBound = (node: AstNode, name: string): void => {
      if (useOf(wholeChain(node), true, { context, seen: new Set(), isOfList: true }) !== "answered") return;
      context.report({ node, messageId: "unbounded", data: { name } });
    };

    /** `db.query.users.findMany({ columns, with })`. */
    const checkRelationalFind = (node: AstNode, name: string): void => {
      const tableMember = unwrapExpression(unwrapExpression(node.callee)?.object);
      if (tableMember?.type !== "MemberExpression") return;
      const queryMember = unwrapExpression(tableMember.object);
      if (queryMember?.type !== "MemberExpression" || getMemberPropertyName(queryMember) !== "query") return;
      if (!usesDrizzle && !isDrizzleReceiver(queryMember.object)) return;

      const opts = unwrapExpression(node.arguments?.[0]);
      if (opts !== undefined && opts.type !== "ObjectExpression") return;
      if (opts === undefined || loadsWholeRow(opts, context)) {
        check(node, name, name === "findMany", false);
        return;
      }
      const relation = wholeRelation(opts, context);
      if (relation === undefined) {
        if (name === "findMany" && findsWholeTable(opts)) checkBound(node, name);
        return;
      }
      const use = useOf(wholeChain(node), name === "findMany", { context, seen: new Set() });
      if (use === "answered" || use === "returned") {
        context.report({ node: relation, messageId: "relation", data: { name: getPropertyName(relation.key) ?? "" } });
      }
    };

    /** Whether `literalColumns` had something to report, which says more than a check of whole rows. */
    const reportsUnwritten = (columns: AstNode | undefined, name: string): boolean => {
      const node = literalColumns && columns !== undefined ? unwrittenColumns(columns, context) : undefined;
      if (node !== undefined) context.report({ node, messageId: "literalColumns", data: { name } });
      return node !== undefined;
    };

    const checkSelect = (node: AstNode, columns: AstNode | undefined, name: string): void => {
      const sources = selectSources(node);
      if (sources === undefined || reportsUnwritten(columns, name)) return;
      const tables = tablesOf(sources, context);
      for (const cte of ctesOf(node)) tables.delete(context.sourceCode.getText(unwrapExpression(cte)));
      const whole = columns === undefined && tables.size > 0 ? "flat" : wholeTableIn(columns, tables, context);
      if (whole !== undefined) check(node, name, true, whole === "nested" || sources.length > 1);
      else if (readsWholeTable(node, columns, context)) checkBound(node, name);
    };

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
          checkRelationalFind(node, name);
          return;
        }

        if (name === "returning") {
          const chain = writeChain(node);
          if (!chain.fromWrite || (!usesDrizzle && !chain.hasDrizzleHandle)) return;
          const columns = node.arguments?.[0];
          if (reportsUnwritten(columns, name)) return;
          const whole =
            columns === undefined ? "flat" : wholeTableIn(columns, tablesOf(chain.sources, context), context);
          if (whole !== undefined) check(node, name, true, whole === "nested");
          return;
        }

        const argIndex = SELECT_COLUMNS_ARG_INDEX.get(name);
        if (argIndex === undefined || (!usesDrizzle && !isDrizzleReceiver(callee.object))) return;
        checkSelect(node, node.arguments?.[argIndex], name);
      },
    };
  },
};
