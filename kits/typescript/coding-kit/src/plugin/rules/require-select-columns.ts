import {
  enclosingFunction,
  findVariable,
  getBlockStatements,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  hasUseServerDirective,
  isAstNode,
  isTransparentWrapper,
  nameOf,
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

const JOINS = new Set(["leftJoin", "innerJoin", "rightJoin", "fullJoin", "crossJoin"]);

/** The outermost call of the chain a query starts: all of `db.select().from(t).where(…)`. */
function wholeChain(node: AstNode, onCall?: (method: string | undefined, call: AstNode) => void): AstNode {
  let chain = node;
  let current = node.parent;
  while (current !== null && current !== undefined) {
    if (current.type === "CallExpression" && current.callee === chain) {
      onCall?.(getMemberPropertyName(unwrapExpression(current.callee)), current);
    } else if (!isTransparentWrapper(current) && !(current.type === "MemberExpression" && current.object === chain)) {
      break;
    }
    chain = current;
    current = current.parent;
  }
  return chain;
}

/** The tables a `.select()` reads, from `.from(t)` and the joins after it, or undefined when it has no `.from()`. */
function selectSources(node: AstNode): readonly AstNode[] | undefined {
  const sources: AstNode[] = [];
  const methods: (string | undefined)[] = [];
  wholeChain(node, (method, call) => {
    methods.push(method);
    const source = call.arguments?.[0];
    if (source !== undefined && (method === "from" || JOINS.has(method ?? ""))) sources.push(source);
  });
  return methods.includes("from") ? sources : undefined;
}

/** A subquery or CTE, `query.as("sq")` or `db.$with("sq").as(query)`: its own `.select()` names the columns. */
function isSubquery(source: AstNode, context: RuleContext): boolean {
  const target = resolveConstExpr(source, context);
  const callee = target?.type === "CallExpression" ? unwrapExpression(target.callee) : undefined;
  return callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "as";
}

/** `getTableColumns(users)`. */
function isTableColumns(node: AstNode | undefined): boolean {
  const name = node?.type === "CallExpression" ? nameOf(node.callee) : undefined;
  return name === "getTableColumns" || name === "getColumns";
}

/** `{ u: users }` over `.from(users)` selects every column of the table, at any depth: `{ by: { user: users } }`. */
function namesWholeTable(fields: AstNode | undefined, sources: readonly AstNode[], context: RuleContext): boolean {
  const textOf = (node: AstNode): string => context.sourceCode.getText(unwrapExpression(node));
  const tables = new Set(sources.filter((source) => !isSubquery(source, context)).map(textOf));
  const holdsTable = (object: AstNode | undefined): boolean =>
    (object?.properties ?? []).some((prop) => {
      const value = isAstNode(prop.value) ? unwrapExpression(prop.value) : undefined;
      return value !== undefined && (isTableColumns(value) || tables.has(textOf(value)) || holdsTable(value));
    });
  return holdsTable(unwrapExpression(fields));
}

/** `getTableColumns(users)`, alone or spread into the columns. */
function takesTableColumns(fields: AstNode | undefined): boolean {
  const target = unwrapExpression(fields);
  return (
    isTableColumns(target) ||
    (target?.properties ?? []).some(
      (prop) => prop.type === "SpreadElement" && takesTableColumns(prop.argument ?? undefined),
    )
  );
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

/**
 * What the code does with the rows: the columns it reads, a response that carries them whole, a function that returns
 * them whole to other files, or something that this file doesn't show.
 */
type RowUse = ReadonlySet<string> | "answered" | "returned" | undefined;

interface Reading {
  readonly context: RuleContext;
  /** The functions whose callers were looked at: two can call each other. */
  readonly seen: Set<AstNode>;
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
  "VariableDeclaration",
  "VariableDeclarator",
]);
/** What takes a function and sends its result to the client: a server function's `.handler()`, a tRPC procedure's rest. */
const SENDS_RESULT = new Set(["handler", "mutation", "query"]);
/** A route's functions, by property or by export, whose result the router sends to the page. */
const ROUTE_DATA = new Set(["action", "loader"]);

/** Whether the client gets what this function returns. */
function answersClient(fn: AstNode): boolean {
  if (isAstNode(fn.body) && hasUseServerDirective(getBlockStatements(fn.body))) return true;
  const holder = fn.parent;
  if (holder?.type === "CallExpression" && holder.arguments?.[0] === fn) {
    return SENDS_RESULT.has(getMemberPropertyName(unwrapExpression(holder.callee)) ?? "");
  }
  if (holder?.type === "Property") return ROUTE_DATA.has(getPropertyName(holder.key, holder.computed === true) ?? "");
  const exported = holder?.type === "VariableDeclarator" ? holder.parent?.parent : holder;
  if (exported?.type !== "ExportNamedDeclaration") return false;
  const name = getIdentifierName(holder?.type === "VariableDeclarator" ? holder.id : fn.id);
  return ROUTE_DATA.has(name ?? "") || hasUseServerDirective(getBlockStatements(exported.parent));
}

/** Whether another file can call this function: it is exported, by itself, in an object or as a method of a class. */
function leavesFile(fn: AstNode): boolean {
  let parent = fn.parent;
  while (parent != null && (HOLDS_FUNCTION.has(parent.type) || isTransparentWrapper(parent))) parent = parent.parent;
  return parent?.type.startsWith("Export") === true;
}

/** What the callers of a function do with the rows that it returns. */
function useOfResult(fn: AstNode, many: boolean, reading: Reading): RowUse {
  if (answersClient(fn)) return "answered";
  if (leavesFile(fn)) return "returned";
  if (reading.seen.has(fn)) return NOTHING_READ;
  reading.seen.add(fn);
  const holder = fn.parent;
  // `db.transaction(async (tx) => …)` returns what its callback returns.
  if (holder?.type === "CallExpression") {
    return nameOf(holder.callee) === "transaction" ? useOf(holder, many, reading) : undefined;
  }
  const name = fn.id ?? (holder?.type === "VariableDeclarator" ? holder.id : undefined);
  const uses = isAstNode(name) ? findVariable(name, reading.context)?.references : undefined;
  if (uses === undefined) return undefined;
  const callers = uses.filter(({ init }) => init !== true).map(({ identifier }) => identifier);
  if (callers.length === 0) return "returned";
  return joinUses(
    callers.map((caller) => {
      const { parent } = caller;
      if (parent?.type === "CallExpression" && parent.callee === caller) return useOf(parent, many, reading);
      return parent?.type.startsWith("Export") === true ? "returned" : undefined;
    }),
  );
}

/** What becomes of a value that stays whole: sent to the client, by `c.json(…)` or by a function it calls, or returned. */
function useOfWhole(node: AstNode, many: boolean, reading: Reading): RowUse {
  let value = node;
  let parent = node.parent;
  let isBare = true;
  while (parent != null && HOLDS_ROW.has(parent.type)) {
    isBare &&= KEEPS_VALUE.has(parent.type);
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
  return callee?.type === "MemberExpression" && getMemberPropertyName(callee) === "json" ? "answered" : undefined;
}

/** What `row.name`, `rows[0]`, `rows.length` and `rows.map(…)` do with the value before the dot. */
function useOfMember(member: AstNode, many: boolean, reading: Reading): RowUse {
  const method = member.computed === true ? undefined : getMemberPropertyName(member);
  if (!many) return method === undefined ? undefined : new Set([method]);
  if (member.computed === true) return useOf(member, false, reading);
  if (method === "length") return NOTHING_READ;
  const call = member.parent;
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

export const requireSelectColumns: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Refuse a Drizzle query that loads whole rows when the code around it reads only a few columns, only checks that a row exists, returns the rows to other files as they are, or sends them to a client: in a response, or as the result of a server function, a tRPC procedure, a loader or an action.",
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
    },
    schema: [],
  },
  create(context) {
    let usesDrizzle = false;

    const check = (node: AstNode, name: string, many: boolean, nested: boolean): void => {
      const use = useOf(wholeChain(node), many, { context, seen: new Set() });
      if (use === undefined) return;
      if (use === "answered" || use === "returned") {
        context.report({ node, messageId: use, data: { name } });
      } else if (use.size === 0) {
        context.report({ node, messageId: "noColumns", data: { name } });
      } else if (!nested && use.size <= FEW_COLUMNS) {
        const columns = [...use].map((column) => `\`${column}\``).join(", ");
        context.report({ node, messageId: "fewColumns", data: { name, columns } });
      }
    };

    /** `db.query.users.findMany({ columns })`. */
    const checkRelationalFind = (node: AstNode, name: string): void => {
      const tableMember = unwrapExpression(unwrapExpression(node.callee)?.object);
      if (tableMember?.type !== "MemberExpression") return;
      const queryMember = unwrapExpression(tableMember.object);
      if (queryMember?.type !== "MemberExpression" || getMemberPropertyName(queryMember) !== "query") return;
      if (!usesDrizzle && !isDrizzleReceiver(queryMember.object)) return;

      const opts = unwrapExpression(node.arguments?.[0]);
      if (opts !== undefined && opts.type !== "ObjectExpression") return;
      const value = opts === undefined ? undefined : getObjectProperty(opts, "columns")?.value;
      const picks = isAstNode(value) ? (unwrapExpression(value)?.properties ?? []).map((prop) => prop.value) : [];
      // `{ password: false }` alone returns every other column, new ones included.
      const dropsOnly = picks.every((pick) => isAstNode(pick) && resolveStaticBoolean(pick, context) === false);
      if (value === undefined || (picks.length > 0 && dropsOnly)) check(node, name, name === "findMany", false);
    };

    const checkSelect = (node: AstNode, fields: AstNode | undefined, name: string): void => {
      const sources = selectSources(node);
      if (sources === undefined) return;
      const wholeTable = namesWholeTable(fields, sources, context);
      const all = fields === undefined && !sources.every((source) => isSubquery(source, context));
      if (all || wholeTable || takesTableColumns(fields)) check(node, name, true, wholeTable || sources.length > 1);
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
          const chain = isChainedFromWriteMethod(node);
          if (!chain.fromWrite || (!usesDrizzle && !chain.hasDrizzleHandle)) return;
          const fields = node.arguments?.[0];
          if (fields === undefined || takesTableColumns(fields)) check(node, name, true, false);
          return;
        }

        const argIndex = SELECT_COLUMNS_ARG_INDEX.get(name);
        if (argIndex === undefined || (!usesDrizzle && !isDrizzleReceiver(callee.object))) return;
        checkSelect(node, node.arguments?.[argIndex], name);
      },
    };
  },
};
