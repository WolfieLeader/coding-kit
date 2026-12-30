import {
  calledFunction,
  closest,
  configRelativePaths,
  findVariable,
  FUNCTION_TYPES,
  functionOf,
  getIdentifierName,
  getMemberPropertyName,
  getPropertyName,
  getStringValue,
  isAstNode,
  isTestFile,
  isTransparentWrapper,
  nameOf,
  resolveConstExpr,
  splitWords,
  unwrapExpression,
  walkAst,
  type AstNode,
  type RuleContext,
  type RuleModule,
} from "../ast.ts";

/** `db`, `tx`, `this.prisma`, `readDb` and `getDb()`: what a program calls its database. */
const DATABASE =
  /^(?:db|tx|trx|database|drizzle|kysely|prisma|transaction)$|(?:Db|DB|Database|Drizzle|Kysely|Prisma|Tx)$/;
/** `usersRepo` and `userRepository` of TypeORM. */
const REPOSITORY = /(?:^|[a-z])[rR]epo(?:sitory)?$/;
/** TypeORM's `manager` takes the entity first, `manager.findOne(User, …)`, and any other thing may have that name. */
const MANAGER = /^(?:entityManager|manager)$/;
const SELECTS = new Set(["select", "selectDistinct", "selectDistinctOn"]);
const PRISMA_READS = /^(?:findUnique|findUniqueOrThrow|findFirst|findFirstOrThrow|findMany|count|aggregate|groupBy)$/;
const REPOSITORY_READS = /^(?:find|findBy|findOne|findOneBy|findOneOrFail|findOneByOrFail|findAndCount|count|countBy)$/;

/** What a query is only a part of, and what runs SQLite in the program itself, where a read costs no trip. */
const RUNS_NOTHING = new Set(["as", "getSQL", "toSQL"]);
const RUNS_LOCALLY = new Set(["all", "get", "sync"]);
/** What holds the rows until the transaction ends, in Drizzle and Kysely. */
const LOCKS = new Set(["for", "forKeyShare", "forNoKeyUpdate", "forShare", "forUpdate"]);
/** What takes many promises or effects, and runs them all. */
const RUNS_ALL = new Set(["all", "allSettled", "any", "race"]);
const EACH_ITEM = new Set(["map", "flatMap", "forEach"]);
const LOOPS = new Set(["DoWhileStatement", "ForInStatement", "ForOfStatement", "ForStatement", "WhileStatement"]);

/** Words of a loop that takes many rows a time, or asks the same thing again: `chunks`, `page`, `attempt`, `delays`. */
const NOT_ONE_ROW = new Set(
  ["attempt", "backoff", "batch", "chunk", "delay", "page", "partition", "retry", "slice"].flatMap((word) => [
    word,
    `${word}s`,
    `${word}es`,
  ]),
);
NOT_ONE_ROW.add("retries");

/** They run once, by hand or in a deploy, and row by row on purpose. */
const RUN_ONCE = /(?:^|\/)scripts\/|(?:^|[/._-])(?:backfills?|migrat(?:e|ions?)|seed(?:s|er|ers|ing)?)(?:[/._-]|$)/i;

/** Whether a part of the code has a node like this. */
function has(root: AstNode | null | undefined, matches: (node: AstNode) => boolean): boolean {
  let found = false;
  walkAst(root, (node) => {
    found ||= matches(node);
    return !found;
  });
  return found;
}

/** The node with the `as`, `!` and `?.` around it. */
function outermost(node: AstNode): AstNode {
  let outer = node;
  while (outer.parent != null && isTransparentWrapper(outer.parent)) outer = outer.parent;
  return outer;
}

/** The name of what a method is called on: `db` for `this.db`, `(await getDb())` gives `getDb`. */
function receiverName(node: AstNode | null | undefined): string {
  let target = unwrapExpression(node);
  if (target?.type === "AwaitExpression") target = unwrapExpression(target.argument);
  if (target?.type === "CallExpression") target = unwrapExpression(target.callee);
  return nameOf(target) ?? "";
}

/** Everything called on a query: `from`, `where` and `limit`, and the whole of it. */
function chainOf(call: AstNode): { readonly whole: AstNode; readonly steps: ReadonlySet<string> } {
  const steps = new Set<string>();
  let whole = outermost(call);
  for (;;) {
    const member = whole.parent;
    if (member?.type !== "MemberExpression" || member.object !== whole) break;
    const next = outermost(member).parent;
    if (next?.type !== "CallExpression" || unwrapExpression(next.callee) !== member) break;
    steps.add(getMemberPropertyName(member) ?? "");
    whole = outermost(next);
  }
  return { whole, steps };
}

/** The whole query that a call starts, when it reads from a server's database through Drizzle, Prisma, Kysely or TypeORM. */
function readQuery(call: AstNode): AstNode | undefined {
  const callee = unwrapExpression(call.callee);
  const method = getMemberPropertyName(callee) ?? "";
  const owner = unwrapExpression(callee?.object);
  const isOnDatabase = DATABASE.test(receiverName(owner));
  // `db.query.users.findMany()` and `prisma.user.findMany()`.
  const model = owner?.type === "MemberExpression" ? unwrapExpression(owner.object) : undefined;
  const isModelRead =
    PRISMA_READS.test(method) &&
    (DATABASE.test(receiverName(model)) ||
      (getMemberPropertyName(model) === "query" && DATABASE.test(receiverName(model?.object))));
  const isRepository =
    REPOSITORY.test(nameOf(owner) ?? "") ||
    receiverName(owner) === "getRepository" ||
    (MANAGER.test(nameOf(owner) ?? "") && /^[A-Z]/.test(nameOf(call.arguments?.[0]) ?? ""));
  const isRepositoryRead = REPOSITORY_READS.test(method) && isRepository;
  const isSelect = isOnDatabase && (SELECTS.has(method) || method === "selectFrom");
  if (!isSelect && !isModelRead && !isRepositoryRead) return undefined;
  // `repository.find((order) => …)` is one of an array.
  if (isRepositoryRead && FUNCTION_TYPES.has(unwrapExpression(call.arguments?.[0])?.type ?? "")) return undefined;
  const { whole, steps } = chainOf(call);
  if (SELECTS.has(method) && !steps.has("from")) return undefined;
  return [...steps].some((step) => RUNS_NOTHING.has(step) || RUNS_LOCALLY.has(step)) ? undefined : whole;
}

/** `Promise.all(…)` and `Effect.all(…)`. */
function runsAll(call: AstNode): boolean {
  const callee = unwrapExpression(call.callee);
  const owner = getIdentifierName(unwrapExpression(callee?.object));
  return (owner === "Promise" || owner === "Effect") && RUNS_ALL.has(getMemberPropertyName(callee) ?? "");
}

/** `items.map(fn)`, `Effect.forEach(items, fn)` and `Effect.forEach(fn)`. `Effect.map(fn)` runs once. */
function runsForEach(call: AstNode, fn: AstNode): boolean {
  const callee = unwrapExpression(call.callee);
  const method = getMemberPropertyName(callee) ?? "";
  const owner = getIdentifierName(unwrapExpression(callee?.object)) ?? "";
  if (owner === "Effect") return method === "forEach";
  return EACH_ITEM.has(method) && !/^[A-Z][a-z]/.test(owner) && unwrapExpression(call.arguments?.[0]) === fn;
}

/** `Effect.fn("load")(fn)` and `Effect.fnUntraced(fn)` around a function, which run it each time that they are called. */
function inEffectFn(fn: AstNode): AstNode {
  const call = outermost(fn).parent;
  if (call?.type !== "CallExpression" || call.arguments?.[0] !== outermost(fn)) return fn;
  let maker = unwrapExpression(call.callee);
  if (maker?.type === "CallExpression") maker = unwrapExpression(maker.callee);
  const isEffect = getIdentifierName(unwrapExpression(maker?.object)) === "Effect";
  return isEffect && /^fn(?:Untraced(?:Eager)?)?$/.test(getMemberPropertyName(maker) ?? "") ? call : fn;
}

/** The call that gets a function: `run(fn)`, and `Effect.tryPromise({ try: fn })`. */
function callOf(fn: AstNode): AstNode | undefined {
  const { parent } = outermost(fn);
  const holder = parent?.type === "Property" ? outermost(parent.parent ?? parent).parent : parent;
  return holder?.type === "CallExpression" ? holder : undefined;
}

interface Loop {
  readonly node: AstNode;
  /** What it goes through: `users` in `for (const user of users)` and `users.map(…)`. */
  readonly list: AstNode | undefined;
  /** Where the item gets its name. */
  readonly item: AstNode | undefined;
}

/** A query, or a call that runs one, where the code still has to wait for it: what its value goes into. */
function passesOn(value: AstNode, parent: AstNode): boolean {
  switch (parent.type) {
    case "ArrayExpression":
    case "LogicalExpression":
    case "MemberExpression":
      return true;
    case "ConditionalExpression":
      return parent.test !== value;
    case "CallExpression":
      return parent.callee === value || runsAll(parent) || nameOf(parent.callee) === "pipe";
    default:
      return isTransparentWrapper(parent);
  }
}

/** The loop that `fn` is the body of: `ids.map(fn)` and `Effect.forEach(ids, fn)`. */
function loopOfCall(call: AstNode, fn: AstNode, item: AstNode | undefined, isAwaited: boolean): Loop | undefined {
  const callee = unwrapExpression(call.callee);
  const isEffect = getIdentifierName(unwrapExpression(callee?.object)) === "Effect";
  const taker = outermost(call).parent;
  // Nobody waits for the queries of `ids.map((id) => db.select()…)` by itself: `db.batch` may send them at once.
  if (!isAwaited && !isEffect && !(taker?.type === "CallExpression" && runsAll(taker))) return undefined;
  const [first] = call.arguments ?? [];
  const list = !isEffect ? callee?.object : first === outermost(fn) ? undefined : first;
  return { node: call, list: list ?? undefined, item };
}

/** The loop whose body holds `node`, or undefined for the list of a `for…of`, which is read once. */
function loopOfStatement(loop: AstNode, node: AstNode): Loop | undefined {
  if (!LOOPS.has(loop.type) || loop.body !== node) return undefined;
  const isOverList = loop.type === "ForOfStatement" || loop.type === "ForInStatement";
  return {
    node: loop,
    list: isOverList ? (loop.right ?? undefined) : undefined,
    item: isOverList ? (loop.left ?? undefined) : undefined,
  };
}

/** The closest loop that runs this query for each of its items, or undefined when the file shows none. */
function loopAround(query: AstNode): Loop | undefined {
  let node = query;
  // A query does nothing until someone waits for it.
  let isAwaited = false;
  for (let parent = node.parent; parent != null; parent = node.parent) {
    if (FUNCTION_TYPES.has(parent.type) || (!isAwaited && parent.type === "ReturnStatement")) {
      const fn = closest(parent, ({ type }) => FUNCTION_TYPES.has(type));
      const given = fn === undefined ? undefined : inEffectFn(fn);
      const call = given === undefined ? undefined : callOf(given);
      if (given === undefined || call === undefined) return undefined;
      if (runsForEach(call, given)) return loopOfCall(call, given, fn?.params?.[0], isAwaited);
      // `await db.transaction(async (tx) => …)`: the call runs the function, for whoever waits for the call.
      node = call;
      isAwaited = false;
      continue;
    }
    if (parent.type === "AwaitExpression" || parent.type === "YieldExpression") isAwaited = true;
    const loop = isAwaited ? loopOfStatement(parent, node) : undefined;
    if (loop !== undefined) return loop;
    // `while (await hasMore())` asks again until the answer changes.
    const isAskedAgain = LOOPS.has(parent.type) && parent.test === node;
    if (isAskedAgain || (!isAwaited && !passesOn(node, parent))) return undefined;
    node = parent;
  }
  return undefined;
}

function isInside(node: AstNode | undefined, outer: AstNode | undefined): boolean {
  return (
    node !== undefined && outer !== undefined && node.range[0] >= outer.range[0] && node.range[1] <= outer.range[1]
  );
}

/** Whether this part of the code gives the variable `name` a value, or with `isNew`, declares it. */
function isWrittenIn(name: AstNode | null | undefined, part: AstNode, context: RuleContext, isNew = false): boolean {
  const variable = name?.type === "Identifier" ? findVariable(name, context) : undefined;
  const writes = (variable?.references ?? []).filter((ref) => ref.isWrite?.() === true);
  const places = isNew ? (variable?.defs ?? []).map((def) => def.name) : writes.map((ref) => ref.identifier);
  return places.some((place) => isInside(place, part));
}

/** `id` in `for (const id of ids)` and in `ids.map((id) => …)`. */
function itemName(item: AstNode | undefined): string | undefined {
  return getIdentifierName(item?.type === "VariableDeclaration" ? item.declarations?.[0]?.id : item);
}

/** `chunk(ids, 100)`, `batches` and `RETRY_DELAYS`: the loop takes many rows a time, or tries again. */
function saysMany(name: string | undefined): boolean {
  return splitWords(name ?? "").some((word) => NOT_ONE_ROW.has(word));
}

/** `ids` in `ids.push(id)`, `ids.splice(0, 100)` and `ids.slice(at, at + 100)`. */
function hasCallOn(list: AstNode | undefined, methods: RegExp, context: RuleContext, within?: AstNode): boolean {
  const { references = [] } = (list === undefined ? undefined : findVariable(list, context)) ?? {};
  return references.some(({ identifier }) => {
    const member = outermost(identifier).parent;
    const isCall = member?.parent?.type === "CallExpression" && member.parent.callee === member;
    return isCall && methods.test(getMemberPropertyName(member) ?? "") && (!within || isInside(identifier, within));
  });
}

/** Whether each item of a list is many rows: `chunk(ids, 100)`, `batches` and `chunks.entries()`. One `batch` holds one row each. */
function listsMany(list: AstNode): boolean {
  const callee = list.type === "CallExpression" ? unwrapExpression(list.callee) : undefined;
  if (/^(?:entries|values)$/.test(getMemberPropertyName(callee) ?? "")) return saysMany(nameOf(callee?.object));
  const words = splitWords(receiverName(list));
  return words.some((word) => NOT_ONE_ROW.has(word) && (callee !== undefined || word.endsWith("s")));
}

/** `["day", "week"]`, `KINDS` and `Object.values(Role)`: as many queries as the code says, however much data there is. */
function isFixedList(list: AstNode, context: RuleContext): boolean {
  const written = resolveConstExpr(list, context);
  if (written?.type === "ArrayExpression") {
    const items = written.elements ?? [];
    // `const ids = []` gets its items later.
    const isFilled = hasCallOn(unwrapExpression(list), /^(?:push|unshift|splice)$/, context);
    return items.length > 0 && !isFilled && items.every((item) => item?.type !== "SpreadElement");
  }
  const callee = written?.type === "CallExpression" ? unwrapExpression(written.callee) : undefined;
  // `Object.values(Role)` and `Array.from({ length: 3 })`.
  const isMade = /^(?:Array|Object)$/.test(getIdentifierName(unwrapExpression(callee?.object)) ?? "");
  const source = isMade ? resolveConstExpr(written?.arguments?.[0], context) : written;
  return (source?.properties?.length ?? 0) > 0 || /^[A-Z]/.test(nameOf(source) ?? "");
}

/** `for (let i = 0; i < ids.length; i++)` and `while (queue.length > 0)`: one item a time, for all there are. */
function countsItems(loop: AstNode, context: RuleContext): boolean {
  // `i += 100`.
  const step = unwrapExpression(loop.update);
  if (step?.type === "AssignmentExpression" && unwrapExpression(step.right)?.value !== 1) return false;
  return has(loop.test, (node) => {
    const count = resolveConstExpr(node, context);
    if (!/^(?:length|size)$/.test(getMemberPropertyName(count) ?? "")) return false;
    const list = unwrapExpression(count?.object);
    // `while (rows.length > 0) { rows = await nextRows(); }` reads until nothing is left.
    return !isWrittenIn(list, loop, context) && !hasCallOn(list, /^(?:slice|splice)$/, context, loop);
  });
}

/** `inArray(users.id, ids)` and `{ in: ids }` for the item `ids` of the loop: the query takes a list of its own. */
function takesWholeItem(query: AstNode, item: string | undefined): boolean {
  const isItem = (given: unknown): boolean => {
    let list = isAstNode(given) ? unwrapExpression(given) : undefined;
    // `ids.map((row) => row.id)`.
    while (list?.type === "CallExpression") list = unwrapExpression(unwrapExpression(list.callee)?.object);
    return item !== undefined && getIdentifierName(list) === item;
  };
  return has(query, (node) => {
    if (node.type === "Property") return getPropertyName(node.key) === "in" && isItem(node.value);
    if (node.type !== "CallExpression") return false;
    // Kysely's `where("id", "in", ids)`.
    const isIn =
      /^(?:inArray|In|any)$/.test(nameOf(node.callee) ?? "") || getStringValue(node.arguments?.at(-2)) === "in";
    return isIn && isItem(node.arguments?.at(-1));
  });
}

const WRITES = /^(?:create|delete|insert|update|upsert)/;

/** The table of `.from(users)` and `.delete(users)`, or the model of `prisma.user.count()`. */
function tableOf(call: AstNode, context: RuleContext): string | undefined {
  const callee = unwrapExpression(call.callee);
  const isOnDatabase = DATABASE.test(receiverName(callee?.object));
  const table = isOnDatabase || nameOf(callee) === "from" ? call.arguments?.[0] : callee?.object;
  return table == null ? undefined : context.sourceCode.getText(table);
}

/** `await db.delete(files)…` and then a count of `files`: read before the loop, the answer would be an old one. */
function readsOwnWrite(query: AstNode, at: AstNode, loop: AstNode, context: RuleContext): boolean {
  const read = new Set<string>();
  walkAst(query, (node) => {
    const table = node.type === "CallExpression" ? tableOf(node, context) : undefined;
    if (table !== undefined) read.add(table);
  });
  return has(loop, (node) => {
    if (node.type !== "CallExpression" || node.range[0] >= at.range[0]) return false;
    return (
      WRITES.test(getMemberPropertyName(unwrapExpression(node.callee)) ?? "") && read.has(tableOf(node, context) ?? "")
    );
  });
}

/** `if (!files) files = await …` and `files ??= await …`: the first item loads it for all of them. */
function loadsOnce(query: AstNode, loop: AstNode, context: RuleContext): boolean {
  const isKept = (name: AstNode | null | undefined, within: AstNode): boolean =>
    isWrittenIn(name, within, context) && !isWrittenIn(name, loop, context, true);
  for (let node = query.parent; node != null && node !== loop; node = node.parent) {
    const within = node;
    const isGuarded = node.type === "IfStatement" && has(node.test, (part) => isKept(part, within));
    if (isGuarded || (/^(?:\?\?|\|\|)=$/.test(node.operator ?? "") && isKept(node.left, node))) return true;
  }
  return false;
}

/** `shard.db.select()` and `getDb(shard).select()` for the item `shard`: each query goes to a database of its own. */
function isOnOwnDatabase(call: AstNode, loop: Loop, context: RuleContext): boolean {
  const isOfItem = (name: AstNode): boolean => {
    const defined = findVariable(name, context)?.defs?.[0];
    const isMade = defined?.node?.type === "VariableDeclarator" && isInside(defined.node, loop.node);
    return isMade || isInside(defined?.name ?? undefined, loop.item);
  };
  // `loadUser(shard.db, id)`.
  if (call.arguments?.some((given) => DATABASE.test(receiverName(given)) && has(given, isOfItem)) === true) return true;
  let root = unwrapExpression(call.callee);
  while (root?.type === "MemberExpression" || root?.type === "CallExpression") {
    if (root.arguments?.some((given) => has(given, isOfItem)) === true) return true;
    root = unwrapExpression(root.type === "CallExpression" ? root.callee : root.object);
  }
  return root !== undefined && isOfItem(root);
}

/** A row that each item locks in a transaction of its own: one query would hold all of them until the last is done. */
function locksItsRow(query: AstNode, call: AstNode, loop: AstNode): boolean {
  if (![...chainOf(call).steps].some((step) => LOCKS.has(step))) return false;
  const isTransaction = (node: AstNode): boolean =>
    node.type === "CallExpression" && has(node.callee, (part) => nameOf(part) === "transaction");
  return closest(query.parent, (node) => node === loop || isTransaction(node)) !== loop;
}

interface Asked {
  /** The whole query. */
  readonly query: AstNode;
  readonly loop: Loop;
}

/**
 * The query of a function that only loads: `const loadUser = (id) => db.select().from(users).where(eq(users.id, id))`.
 * One that does more for each item, such as send a letter, is the work of the loop, and one that takes a list is no loop.
 */
function loadedBy(helper: AstNode, context: RuleContext): AstNode | undefined {
  const found: { readonly query: AstNode; readonly call: AstNode }[] = [];
  let waits = 0;
  walkAst(isAstNode(helper.body) ? helper.body : undefined, (node) => {
    if (FUNCTION_TYPES.has(node.type) || node.type === "IfStatement") waits += 2;
    if (node.type === "AwaitExpression" || node.type === "YieldExpression") waits += 1;
    const query = node.type === "CallExpression" ? readQuery(node) : undefined;
    if (query !== undefined) found.push({ query, call: node });
    return waits < 2;
  });
  const [only] = found;
  if (only === undefined || waits > 1 || [...chainOf(only.call).steps].some((step) => LOCKS.has(step)))
    return undefined;
  const params = (helper.params ?? []).map((param) => getIdentifierName(param));
  const isAskedByParam = has(only.query, (node) => {
    const defined = node.type === "Identifier" ? findVariable(node, context)?.defs?.[0]?.name : undefined;
    return (
      defined != null &&
      !DATABASE.test(nameOf(defined) ?? "") &&
      (helper.params ?? []).some((param) => isInside(defined, param))
    );
  });
  return isAskedByParam && !params.some((param) => takesWholeItem(only.query, param)) ? only.query : undefined;
}

/** The query that a call sends once for each item of a loop: in place, or in a function of this file. */
function askedInLoop(call: AstNode, context: RuleContext): Asked | undefined {
  const query = readQuery(call);
  if (query !== undefined) {
    const loop = loopAround(query);
    return loop && { query, loop };
  }
  // `ids.map(loadUser)`.
  const [given] = call.arguments ?? [];
  const isMapped = given?.type === "Identifier" && runsForEach(call, given);
  const helper = isMapped ? functionOf(given, context) : calledFunction(call, context);
  const loop =
    helper === undefined ? undefined : isMapped ? loopOfCall(call, given, helper.params?.[0], false) : loopAround(call);
  const loaded = helper === undefined || loop === undefined ? undefined : loadedBy(helper, context);
  return loaded && loop && { query: loaded, loop };
}

export const noQueryInLoop: RuleModule = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Refuse an ORM read that a loop sends once for each item (N+1). Ask for all the rows in one query, with a list of keys or a join.",
    },
    messages: {
      queryInLoop:
        "This loop sends `{{query}}` once for each item, and waits for a trip to the database each time. Read all the rows in one query before the loop (`inArray(…)`, `{ in: ids }` or a join), and look each one up in a `Map`.",
    },
    schema: [],
  },
  create(context) {
    if (isTestFile(context)) return {};
    return {
      CallExpression(node) {
        const asked = askedInLoop(node, context);
        if (asked === undefined) return;
        const { query, loop } = asked;
        const { list, item } = loop;
        const isCounter = LOOPS.has(loop.node.type) && item === undefined;
        const isFixed = list !== undefined && (listsMany(list) || isFixedList(list, context));
        const isOnePerItem = isCounter ? countsItems(loop.node, context) : !isFixed && !saysMany(itemName(item));
        const hasReason =
          // `for await (const id of stream)`: the ids come one by one.
          loop.node.await === true ||
          locksItsRow(query, node, loop.node) ||
          takesWholeItem(query, itemName(item)) ||
          loadsOnce(node, loop.node, context) ||
          readsOwnWrite(query, node, loop.node, context) ||
          isOnOwnDatabase(node, loop, context);
        if (!isOnePerItem || hasReason || configRelativePaths(context).some((path) => RUN_ONCE.test(path))) return;
        context.report({
          node,
          messageId: "queryInLoop",
          data: { query: context.sourceCode.getText(node.callee ?? node) },
        });
      },
    };
  },
};
