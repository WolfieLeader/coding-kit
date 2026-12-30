import {
  asNodeList,
  closest,
  findVariable,
  getIdentifierName,
  getMemberPropertyName,
  getObjectProperty,
  getPropertyName,
  getStringValue,
  importedName,
  invocationOf,
  isAstNode,
  isDrizzleSource,
  nameOf,
  resolveConstExpr,
  resolveStaticString,
  splitWords,
  unwrapExpression,
  type AstNode,
  type RuleContext,
  type RuleModule,
  type ScopeVariable,
} from "../ast.ts";
import { isChecked, originOf } from "../origin.ts";

const RAW_SQL_RECEIVERS = new Set(["sql", "Prisma", "knex", "kysely"]);
const QUERY_SINK_METHODS = new Set([
  "query",
  "execute",
  "exec",
  "prepare",
  "unsafe",
  "$queryRawUnsafe",
  "$executeRawUnsafe",
]);
/**
 * They read rows one by one, or run a statement on SQLite. A chat model has a `stream` too, and a cache has a `get`, so
 * the text has to be a whole statement.
 */
const STATEMENT_METHODS = new Set(["cursor", "stream", "all", "get", "run"]);
/** `client.query(new Cursor(text, values))`, and `new QueryStream(text, values)`. */
const ROW_BY_ROW_PACKAGES = new Set(["pg-cursor", "pg-query-stream"]);
const PG_DRIVER_METHODS = new Set(["query", "queryTyped", "stream", "copyFrom", "copyTo"]);

const SQL_STATEMENT_START_PATTERNS: readonly RegExp[] = [
  /^SELECT\b[\s\S]+\bFROM\b/,
  /^select\s+(?:\*|[\w."`]+(?:\s*,\s*[\w."`]+)*)\s+from\b/i,
  /^(?:INSERT|REPLACE|MERGE)\s+INTO\b/i,
  /^UPDATE\s+[\w."`]+\s+SET\b/i,
  /^DELETE\s+FROM\b/i,
  /^(?:CREATE|DROP|ALTER|TRUNCATE)\s+(?:TABLE|INDEX|VIEW|SCHEMA|DATABASE)\b/i,
  /^WITH\b[\s\S]+\b(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b/i,
];

const TEST_TITLE_CALLERS = new Set(["test", "it", "describe"]);
const TEST_TITLE_MODIFIERS = new Set([
  "skip",
  "only",
  "todo",
  "concurrent",
  "sequential",
  "each",
  "for",
  "runIf",
  "skipIf",
  "fails",
  "effect",
  "scoped",
  "live",
  "scopedLive",
]);

function stripLeadingSqlPrefix(raw: string): string {
  let rest = raw.trimStart();
  for (let i = 0; i < 12; i += 1) {
    if (rest.startsWith("--")) {
      const nl = rest.indexOf("\n");
      if (nl === -1) return "";
      rest = rest.slice(nl + 1).trimStart();
      continue;
    }
    if (rest.startsWith("/*")) {
      const end = rest.indexOf("*/", 2);
      if (end === -1) return "";
      rest = rest.slice(end + 2).trimStart();
      continue;
    }
    if (rest.startsWith("(")) {
      rest = rest.slice(1).trimStart();
      continue;
    }
    const explainMatch = /^EXPLAIN(?:\s+(?:ANALYZE|\([^)]*\)))*\s+/i.exec(rest);
    if (explainMatch !== null) {
      rest = rest.slice(explainMatch[0].length).trimStart();
      continue;
    }
    const txPrefix = /^(?:BEGIN(?:\s+TRANSACTION)?\s*|SET\s+(?:LOCAL\s+)?[\w.]+\s*=[^;]+|RESET\s+[\w.]+\s*);\s*/i.exec(
      rest,
    );
    if (txPrefix !== null) {
      rest = rest.slice(txPrefix[0].length).trimStart();
      continue;
    }
    break;
  }
  return rest;
}

function isNonSqlMessageContext(node: AstNode): boolean {
  const parent = node.parent;
  if (parent === null || parent === undefined) return false;
  if (parent.type === "NewExpression") {
    const ctor = getIdentifierName(unwrapExpression(parent.callee));
    if (ctor !== undefined && ctor.endsWith("Error")) return true;
  }
  if (parent.type === "CallExpression") {
    const callee = unwrapExpression(parent.callee);
    if (callee?.type === "Identifier") {
      const name = getIdentifierName(callee);
      if (parent.arguments?.[0] === node && name !== undefined && TEST_TITLE_CALLERS.has(name)) {
        return true;
      }
      if (parent.arguments?.[1] === node && name === "expect") {
        return true;
      }
      return false;
    }
    if (callee?.type === "MemberExpression") {
      const rootName = getIdentifierName(unwrapExpression(callee.object));
      const propName = getMemberPropertyName(callee);
      if (
        parent.arguments?.[0] === node &&
        rootName !== undefined &&
        TEST_TITLE_CALLERS.has(rootName) &&
        propName !== undefined &&
        TEST_TITLE_MODIFIERS.has(propName)
      ) {
        return true;
      }
      if (parent.arguments?.[1] === node && rootName === "expect" && propName === "soft") {
        return true;
      }
    }
  }
  return false;
}

const LOOSE_SQL_VERB_IN_SINK = /\b(?:SELECT|INSERT|UPDATE|DELETE|WITH|CREATE|DROP|ALTER|TRUNCATE)\b/i;

/** Every pattern above and `LOOSE_SQL_VERB_IN_SINK` need one of these. */
const SQL_WORD = /SELECT|INSERT|REPLACE|MERGE|UPDATE|DELETE|WITH|CREATE|DROP|ALTER|TRUNCATE/i;

const PG_DRIVER_SOURCES = new Set([
  "pg",
  "postgres",
  "drizzle-orm/postgres",
  "drizzle-orm/postgres-js",
  "drizzle-orm/node-postgres",
  "drizzle-orm/neon-http",
  "drizzle-orm/neon-serverless",
  "drizzle-orm/pglite",
]);

function isPgDriverSource(source: string): boolean {
  return PG_DRIVER_SOURCES.has(source) || source.startsWith("drizzle-orm/postgres/");
}

/** Stand for a part of the text that the code doesn't fix: one the file can't trace, and one that lets any text in. */
const OPEN = "\u0001";
const ANY_TEXT = "\u0002";

/** Where a bind parameter can go: `= $1`, `LIKE $1`, `IN ($1`, `VALUES ($1, $2`. */
const VALUE_POSITION = /(?:[=<>]|\b(?:BETWEEN|I?LIKE|LIMIT|OFFSET)\b|\b(?:IN|VALUES)\s*\((?:[^()]*,)?)\s*\u0001/i;
/** They take no bind parameter anywhere, so an open part can only be checked by hand. */
const NEVER_BINDS =
  /^\s*(?:ALTER|COMMENT|COPY|CREATE|DROP|EXECUTE|GRANT|LISTEN|LOCK|NOTIFY|PREPARE|RESET|REVOKE|SET|TRUNCATE|VACUUM)\b/i;

/** True for `name = '\u0001'`: an odd number of quotes comes before the open part. */
function hasOpenPartInQuotes(text: string): boolean {
  let quotes = 0;
  for (const char of text) {
    if (char === "'") quotes += 1;
    if (char === OPEN && quotes % 2 === 1) return true;
  }
  return false;
}

/**
 * True when a value goes into the SQL text that should be bound, or a name goes in that can be any text. An open name,
 * such as a table that a caller picks, isn't reported: SQL can't bind one, and the file doesn't show a problem.
 */
function letsInputIn(text: string): boolean {
  if (text.includes(ANY_TEXT)) return true;
  return !NEVER_BINDS.test(text) && (hasOpenPartInQuotes(text) || VALUE_POSITION.test(text));
}

/** The file or the folder of a schema: `./db/schema.ts`, `@acme/db`, `../tables/users.ts`. */
const SCHEMA_SOURCE = /(?:^|[/@_.-])(?:database|db|drizzle|entities|models?|schemas?|tables?)(?:[/_.-]|$)/i;
/** A name for what a visitor sent, or for the visitor. A schema has a `session` table too, and a query then takes it. */
const REQUEST_NAME = /^(?:body|c|ctx|input|params|query|req|request|session|user)$/i;
/** `pgTable("users", …)` and `pgTable.withRLS("users", …)` of Drizzle. */
const MAKES_TABLE = /^(?:(?:cockroach|gel|mssql|mysql|pg|singlestore|sqlite)Table|table)(?:\.withRLS)?$/;
const DATABASE_WORDS = new Set(["database", "db", "drizzle", "orm", "transaction", "trx", "tx"]);

/** `db`, `this.db`, `getDb()`, `db.with(old)`, and `client` after `const client = drizzle(url)`. */
function isDatabase(node: AstNode | null | undefined, context: RuleContext): boolean {
  let part = unwrapExpression(node);
  while (part !== undefined) {
    const made = resolveConstExpr(part, context);
    const names = [nameOf(part), nameOf(part.callee), nameOf(made?.callee)];
    if (names.some((name) => splitWords(name ?? "").some((word) => DATABASE_WORDS.has(word)))) return true;
    part = unwrapExpression(part.type === "CallExpression" ? part.callee : part.object);
  }
  return false;
}

/** Whether the code gives this table to a query: `db.insert(users)`, and `users` in `.from(users)` and `.leftJoin(users, …)`. */
function isQueried(table: AstNode, context: RuleContext): boolean {
  const { parent: call } = table;
  if (call?.type !== "CallExpression" || call.arguments?.[0] !== table) return false;
  const callee = unwrapExpression(call.callee);
  const method = getMemberPropertyName(callee) ?? "";
  // `Array.from(session)` and `path.join(session)` have no call before them.
  if (/^from$|^\w*[jJ]oin$/.test(method)) return unwrapExpression(callee?.object)?.type === "CallExpression";
  const next = getMemberPropertyName(call.parent);
  // `cache.delete(session)` is no query, and `client.insert(users).values(…)` is one.
  const isBuilder = (method === "insert" && next === "values") || (method === "update" && next === "set");
  return isBuilder || (/^(?:delete|insert|into|update)$/.test(method) && isDatabase(callee?.object, context));
}

/** Whether a name comes from an import, and isn't what a visitor sent: `TABLES.users`. */
function isImportedName(node: AstNode | null | undefined, context: RuleContext): boolean {
  const target = unwrapExpression(node);
  const root = target?.type === "MemberExpression" ? unwrapExpression(target.object) : target;
  if (root?.type !== "Identifier" || REQUEST_NAME.test(getIdentifierName(root) ?? "")) return false;
  return findVariable(root, context)?.defs?.[0]?.node?.type.startsWith("Import") === true;
}

/** Whether a call makes a table with a name that the code writes. `table(req.body)` can be a function that reads input. */
function makesTable(call: AstNode, context: RuleContext): boolean {
  const [given] = call.arguments ?? [];
  if (resolveStaticString(given, context) === undefined && !isImportedName(given, context)) return false;
  const callee = unwrapExpression(call.callee);
  const { from = "", name = "" } = importedName(callee, context) ?? {};
  if (isDrizzleSource(from)) return MAKES_TABLE.test(name);
  // Another file hands the maker on: `pgTable`, `createTable` of `./schema/table.ts`, and `authSchema.table(…)`.
  const isMaker = /^(?!table$)\w*[tT]able(?:\.withRLS)?$/.test(name);
  if (isMaker && (MAKES_TABLE.test(name) || SCHEMA_SOURCE.test(from))) return true;
  if (/[sS]chema\.table$/.test(name)) return true;
  // `const createTable = pgTableCreator((name) => `app_${name}`)`, and `pgSchema("auth").table("users", …)`.
  const maker = resolveConstExpr(callee?.type === "MemberExpression" ? callee.object : callee, context);
  const wanted = callee?.type === "MemberExpression" ? /Schema$/ : /TableCreator$/;
  const { from: source = "", name: made = "" } = importedName(maker?.callee, context) ?? {};
  return isDrizzleSource(source) && wanted.test(made);
}

/** `users` and `schema.users`: a table of this file, or an import that is one by its path or by its use. */
function isTable(table: AstNode | undefined, context: RuleContext): boolean {
  const isMember = table?.type === "MemberExpression";
  const root = isMember ? unwrapExpression(table.object) : table;
  const variable = root?.type === "Identifier" ? findVariable(root, context) : undefined;
  const declared = variable?.defs?.[0]?.node;
  if (declared?.type === "VariableDeclarator") {
    const made = isMember ? undefined : resolveConstExpr(root, context);
    if (made?.type !== "CallExpression") return false;
    if (makesTable(made, context)) return true;
    // `const users = makeUsers()` is a table when a query writes to it.
    const isMade = isImportedName(made.callee, context) && !made.arguments?.length;
    return isMade && (variable?.references ?? []).some(({ identifier }) => isQueried(identifier, context));
  }
  if (declared?.type.startsWith("Import") !== true) return false;
  const name = isMember ? getMemberPropertyName(table) : undefined;
  const isVisitor = [getIdentifierName(root), name].some((part) => REQUEST_NAME.test(part ?? ""));
  if (!isVisitor && SCHEMA_SOURCE.test(getStringValue(declared.parent?.source) ?? "")) return true;
  return (variable?.references ?? []).some(({ identifier }) => {
    const { parent } = identifier;
    const used = isMember && getMemberPropertyName(parent) === name ? parent : isMember ? undefined : identifier;
    return used != null && isQueried(used, context);
  });
}

/** `users.lastLogin.name`: Drizzle's name of a column, which the schema writes. `req.body.user.name` is a visitor's. */
function isColumnName(node: AstNode, context: RuleContext): boolean {
  const column = getMemberPropertyName(node) === "name" ? unwrapExpression(node.object) : undefined;
  return column?.type === "MemberExpression" && isTable(unwrapExpression(column.object), context);
}

function originMark(node: AstNode, context: RuleContext): string {
  if (isColumnName(node, context)) return " fixed ";
  const origin = originOf(node, context, "sql");
  return origin === "fixed" ? " fixed " : origin === "unknown" ? OPEN : ANY_TEXT;
}

/** What `text += part` and `text = text + part` put into a variable before this use of it. */
function writesBefore(use: AstNode, context: RuleContext): readonly AstNode[] {
  const { defs, references = [] } = findVariable(use, context) ?? {};
  const start = defs?.[0]?.node?.init;
  if (start == null) return [];
  const writes = references.flatMap(({ identifier }) => {
    const { parent } = identifier;
    const isBefore = identifier.range[0] < use.range[0];
    const isWrite = parent?.type === "AssignmentExpression" && parent.left === identifier;
    return isBefore && isWrite && isAstNode(parent.right) ? [parent.right] : [];
  });
  return writes.length === 0 ? [] : [start, ...writes];
}

/** `"SELECT id FROM t".concat(rest)`, and `["SELECT id FROM t", rest].join(" ")`, where the code can add lines later. */
function joinedText(
  call: AstNode,
  part: (inner: AstNode | null | undefined) => string,
  context: RuleContext,
  mark: typeof originMark,
): string | undefined {
  const callee = call.type === "CallExpression" ? unwrapExpression(call.callee) : undefined;
  const method = getMemberPropertyName(callee);
  if (method === "concat") return part(callee?.object) + (call.arguments ?? []).map(part).join("");
  const lines = method === "join" ? resolveConstExpr(callee?.object, context) : undefined;
  if (lines?.type !== "ArrayExpression") return undefined;
  return [...(lines.elements ?? []).map(part), mark(call, context)].join(" ");
}

/**
 * True when any part of the text is open. `sql.raw(…)` and `sql.identifier(…)` bind nothing, so whatever gets into them
 * is SQL, and the code has to show that it is one of its own.
 */
function isOpenText(node: AstNode, context: RuleContext): boolean {
  const text = builtText(node, context);
  return text.includes(OPEN) || text.includes(ANY_TEXT);
}

/**
 * The text a string expression builds, with a mark for each part that the code doesn't fix. Where a part comes from
 * takes far longer to find out than what the text says, so a caller that only wants the words gives its own `mark`.
 */
export function builtText(
  node: AstNode | null | undefined,
  context: RuleContext,
  mark: typeof originMark = originMark,
  depth = 0,
  open: ReadonlySet<ScopeVariable> = new Set(),
): string {
  // `if (!COLUMNS.has(sort)) return` checked the variable, not the expression it came from.
  if (mark === originMark && isAstNode(node) && isChecked(node, context, [], "sql")) return " fixed ";
  const target = resolveConstExpr(node, context);
  const variable = target?.type === "Identifier" ? findVariable(target, context) : undefined;
  // In `text = text + part`, the writes before it made the text so far, and they are being read.
  if (target === undefined || (variable !== undefined && open.has(variable))) return "";
  const literal = getStringValue(target);
  if (literal !== undefined) return literal;
  const within = variable === undefined ? open : new Set([...open, variable]);
  const part = (inner: AstNode | null | undefined): string => builtText(inner, context, mark, depth + 1, within);

  if (depth <= 6) {
    const writes = target.type === "Identifier" ? writesBefore(target, context) : [];
    if (writes.length > 0) return writes.map(part).join(" ");
    if (target.type === "TemplateLiteral") {
      const expressions = target.expressions ?? [];
      return (target.quasis ?? [])
        .map(({ value }, i) => `${value.cooked ?? value.raw}${i < expressions.length ? part(expressions[i]) : ""}`)
        .join("");
    }
    if (target.type === "BinaryExpression" && target.operator === "+") return part(target.left) + part(target.right);
    if (target.type === "ConditionalExpression" && isAstNode(target.consequent)) {
      return `${part(target.consequent)} ${part(target.alternate)}`;
    }
    const joined = joinedText(target, part, context, mark);
    if (joined !== undefined) return joined;
  }
  return mark(target, context);
}

function looksLikeSqlText(text: string, insideSink: boolean): boolean {
  if (insideSink && LOOSE_SQL_VERB_IN_SINK.test(text)) {
    return true;
  }
  const trimmed = stripLeadingSqlPrefix(text);
  return SQL_STATEMENT_START_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function looksLikeSqlTemplate(node: AstNode, insideSink: boolean, context: RuleContext): boolean {
  // Most templates hold no SQL.
  if (!SQL_WORD.test(builtText(node, context, () => OPEN))) return false;
  const text = builtText(node, context);
  return letsInputIn(text) && looksLikeSqlText(text, insideSink);
}

/** prisma.$queryRaw`…` binds each value, as sql`…` does; `$queryRawUnsafe(…)` doesn't. */
const BINDING_TAGS = new Set(["$executeRaw", "$queryRaw"]);
/** Their `sql` only tells an editor what language the text is. */
const TEXT_TAG_PACKAGES = new Set(["code-tag", "common-tags", "fake-tag", "noop-tag"]);

function isStringRaw(node: AstNode | null | undefined): boolean {
  const target = unwrapExpression(node);
  return getMemberPropertyName(target) === "raw" && getIdentifierName(unwrapExpression(target?.object)) === "String";
}

/** Prisma.sql`…`, and the this.sql`…` that a class takes from its base, as Cloudflare's agents do. */
function isBindingMember(tag: AstNode): boolean {
  if (getMemberPropertyName(tag) !== "sql") return false;
  const owner = unwrapExpression(tag.object);
  if (owner?.type !== "ThisExpression") return getIdentifierName(owner) === "Prisma";
  const { superClass, body } = closest(tag, ({ type }) => type.startsWith("Class") && type !== "ClassBody") ?? {};
  const members = isAstNode(body) ? asNodeList(body.body) : [];
  return superClass != null && !members.some(({ key }) => getIdentifierName(key) === "sql");
}

function isSqlTaggedExpression(node: AstNode | undefined, sqlTags: ReadonlySet<string>): boolean {
  const target = unwrapExpression(node);
  if (target?.type !== "TaggedTemplateExpression") return false;
  const tag = unwrapExpression(target.tag);
  const method = tag?.type === "MemberExpression" ? getMemberPropertyName(tag) : undefined;
  if (tag?.type === "MemberExpression") return BINDING_TAGS.has(method ?? "") || isBindingMember(tag);
  const name = getIdentifierName(tag);
  return name !== undefined && sqlTags.has(name);
}

function isRawExecuteArgument(firstArg: AstNode, sqlTags: ReadonlySet<string>): boolean {
  const target = unwrapExpression(firstArg);
  if (target === undefined || isSqlTaggedExpression(target, sqlTags)) return false;
  return (
    (target.type === "Literal" && typeof target.value === "string") ||
    target.type === "TemplateLiteral" ||
    target.type === "BinaryExpression"
  );
}

/** The text of a query: of `client.query({ text })` and `client.cursor({ sql })` too. */
function queryText(query: AstNode): AstNode | undefined {
  const target = unwrapExpression(query);
  if (target?.type !== "ObjectExpression") return target;
  const text = (getObjectProperty(target, "text") ?? getObjectProperty(target, "sql"))?.value;
  return isAstNode(text) ? unwrapExpression(text) : undefined;
}

/** Whether a variable is declared with one of these types: `(text: StaticSql) => …`, `const text: sql.StaticSql = …`. */
function hasType(node: AstNode | undefined, types: ReadonlySet<string>, context: RuleContext): boolean {
  const name = node === undefined || types.size === 0 ? undefined : findVariable(node, context)?.defs?.[0]?.name;
  const type = name?.typeAnnotation?.typeAnnotation;
  const typeName = type?.type === "TSTypeReference" ? type.typeName : undefined;
  return types.has(getIdentifierName(typeName?.type === "TSQualifiedName" ? typeName.right : typeName) ?? "");
}

/** Whether this file writes the whole text of a query, binds its values with a tag, or gets it as a trusted type. */
function isStaticText(
  given: AstNode | undefined,
  sqlTags: ReadonlySet<string>,
  trustedTypes: ReadonlySet<string>,
  context: RuleContext,
): boolean {
  const isTrusted = (part: AstNode | undefined): boolean => hasType(unwrapExpression(part), trustedTypes, context);
  // `const text: StaticSql = load("orders")`: the type says more than the call.
  if (isTrusted(given)) return true;
  const query = resolveConstExpr(given, context);
  // `client.query(new Cursor(text))`.
  if (query?.type === "NewExpression") return isStaticText(query.arguments?.[0], sqlTags, trustedTypes, context);
  const text = query === undefined ? undefined : queryText(query);
  if (text === undefined) return false;
  if (isTrusted(text)) return true;
  if (isSqlTaggedExpression(resolveConstExpr(text, context), sqlTags)) return true;
  return !builtText(text, context, (part) => (isTrusted(part) ? " fixed " : OPEN)).includes(OPEN);
}

/** `client.query(`…`)` and `client.query({ text: `…` })`. */
function isOpenPgQuery(firstArg: AstNode, sqlTags: ReadonlySet<string>, context: RuleContext): boolean {
  if (isSqlTaggedExpression(firstArg, sqlTags)) return false;
  const query = queryText(firstArg);
  const isBuilt = query?.type === "TemplateLiteral" || query?.type === "BinaryExpression";
  return isBuilt && letsInputIn(builtText(query, context));
}

interface NoRawSqlSinksOptions {
  /** Report each text of a Postgres driver that this file doesn't write, also when nothing shows where it is from. */
  readonly requireStaticDriverText?: boolean;
  /** Types of your own whose values are always written in code, for `requireStaticDriverText`: `["StaticSql"]`. */
  readonly trustedTypes?: readonly string[];
}

export const noRawSqlSinks: RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow dynamic arguments to sql.raw()/sql.identifier(), raw string tx.execute()/pg query calls, and untagged template interpolation in SQL queries.",
    },
    messages: {
      dynamicRawSql:
        "Do not pass a dynamic expression to raw SQL builders, which enables SQL injection; use a parameterized sql`...` tagged template or a static literal.",
      dynamicIdentifier:
        "`sql.identifier()` with a dynamic value turns runtime input into SQL syntax; map allowed choices to fixed column/table references.",
      rawExecute:
        "Passing a raw string to `.execute()` runs unparameterized SQL; pass an inline `sql\\`...\\`` tagged template instead.",
      dynamicDriverQuery:
        "Passing a dynamic query string to the Postgres driver enables SQL injection; pass a static query string and bind values via parameters.",
      nonStaticText:
        "This query's text comes from somewhere else, so nobody can see here what it runs. Write the text in the call or in a `const` of this file, and bind the values as parameters.",
      interpolatedSql:
        "Do not interpolate runtime values into a raw SQL template string; use a parameterized sql`...` tagged template or bound query parameters. A table or column name can't be a parameter: first check it against a list of the allowed ones (`if (!COLUMNS.has(sort)) return`).",
    },
    schema: [
      {
        type: "object",
        properties: {
          requireStaticDriverText: { type: "boolean" },
          trustedTypes: { type: "array", items: { type: "string", minLength: 1 } },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = (context.options?.[0] ?? {}) as NoRawSqlSinksOptions;
    const { requireStaticDriverText = false } = options;
    const trustedTypes = new Set(options.trustedTypes);
    const sqlTags = new Set<string>(["sql"]);
    const sqlRawAliases = new Set<string>();
    const sqlIdentifierAliases = new Set<string>();
    const sqlObjectAliases = new Set<string>(RAW_SQL_RECEIVERS);
    const querySinkAliases = new Set<string>();
    const rowByRowClasses = new Set<string>();
    let usesDrizzle = false;
    let usesPgDriver = false;

    /** `raw` and `identifier` for `sql.raw`, `d.sql.identifier` and an alias of either, and `unsafe` for any `x.unsafe`. */
    const builderOf = (callee: AstNode | undefined): "raw" | "identifier" | "unsafe" | undefined => {
      if (callee?.type === "Identifier") {
        const name = getIdentifierName(callee) ?? "";
        return sqlRawAliases.has(name) ? "raw" : sqlIdentifierAliases.has(name) ? "identifier" : undefined;
      }
      const method = getMemberPropertyName(callee);
      if (method === "raw" || method === "identifier") {
        return sqlObjectAliases.has(nameOf(callee?.object) ?? "") ? method : undefined;
      }
      return method === "unsafe" ? method : undefined;
    };

    const isRawCall = (call: AstNode): boolean => {
      const builder = builderOf(unwrapExpression(call.callee));
      return builder === "raw" || builder === "unsafe";
    };

    /** `db.query(…)`, and `run(…)` after `const run = db.query`. */
    const isQuerySinkCall = (call: AstNode): boolean => {
      const callee = unwrapExpression(call.callee);
      const isMember = callee?.type === "MemberExpression";
      return isMember
        ? QUERY_SINK_METHODS.has(getMemberPropertyName(callee) ?? "")
        : querySinkAliases.has(getIdentifierName(callee) ?? "");
    };

    /** The templates that the call around them reported, before `TemplateLiteral` gets to them. */
    const reported = new Set<AstNode>();

    /** The query that a call gets, also in `{ text }` and `{ sql }`. */
    const checkInterpolatedArg = (argument: AstNode, insideSink = true): void => {
      const given = resolveConstExpr(argument, context);
      const isConfig = given?.type === "ObjectExpression";
      const value = isConfig ? (getObjectProperty(given, "text") ?? getObjectProperty(given, "sql"))?.value : argument;
      const text = isAstNode(value) ? unwrapExpression(value) : undefined;
      // Outside a sink a template counts wherever it stands, so `TemplateLiteral` reports it.
      if (text === undefined || reported.has(text) || (text.type === "TemplateLiteral" && !insideSink)) return;
      if (looksLikeSqlTemplate(text, insideSink, context)) {
        reported.add(text);
        context.report({ node: text, messageId: "interpolatedSql" });
      }
    };

    /** Whether the text that a Postgres driver gets has a report of its own. */
    const reportsDriverText = (node: AstNode, method: string, query: AstNode): boolean => {
      const takesText = PG_DRIVER_METHODS.has(method);
      const isOpen = takesText && isOpenPgQuery(query, sqlTags, context);
      const isUnwritten =
        requireStaticDriverText &&
        (takesText || method === "cursor") &&
        !isStaticText(node.arguments?.[0], sqlTags, trustedTypes, context);
      if (!isOpen && !isUnwritten) return false;
      context.report({ node, messageId: isOpen ? "dynamicDriverQuery" : "nonStaticText" });
      return true;
    };

    return {
      ImportDeclaration(node) {
        const source = getStringValue(node.source);
        if (source === undefined) return;
        if (isDrizzleSource(source)) usesDrizzle = true;
        if (isPgDriverSource(source)) usesPgDriver = true;
        if (ROW_BY_ROW_PACKAGES.has(source)) {
          for (const { local } of node.specifiers ?? []) {
            const name = getIdentifierName(local);
            if (name !== undefined) rowByRowClasses.add(name);
          }
        }
        if (TEXT_TAG_PACKAGES.has(source)) {
          for (const { local } of node.specifiers ?? []) sqlTags.delete(getIdentifierName(local) ?? "");
        }
        if (!isDrizzleSource(source)) return;

        for (const spec of node.specifiers ?? []) {
          const local = getIdentifierName(spec.local);
          if (local === undefined) continue;
          if (spec.type === "ImportSpecifier") {
            const imported = getPropertyName(spec.imported);
            if (imported === "sql") {
              sqlTags.add(local);
              sqlObjectAliases.add(local);
            }
          }
        }
      },
      VariableDeclarator(node) {
        const init = unwrapExpression(node.init);
        if (init === undefined) return;
        if (isStringRaw(init)) sqlTags.delete(getIdentifierName(node.id) ?? "");

        // Track `const s = sql;`
        const initName = getIdentifierName(init);
        // Track `const { raw } = d.sql;` as well.
        const isSqlMember = node.id?.type === "ObjectPattern" && init.type === "MemberExpression";
        const objectName = isSqlMember ? getMemberPropertyName(init) : initName;
        if (objectName !== undefined && sqlObjectAliases.has(objectName)) {
          const local = getIdentifierName(node.id);
          if (local !== undefined) {
            sqlObjectAliases.add(local);
            sqlTags.add(local);
          }
          // Track `const { raw, identifier } = sql;` (including string/computed keys)
          if (node.id?.type === "ObjectPattern") {
            for (const prop of node.id.properties ?? []) {
              if (prop.type !== "Property") continue;
              const keyName = getPropertyName(prop.key, Boolean(prop.computed));
              const alias = isAstNode(prop.value) ? getIdentifierName(prop.value) : undefined;
              if (alias === undefined) continue;
              if (keyName === "raw") sqlRawAliases.add(alias);
              if (keyName === "identifier") sqlIdentifierAliases.add(alias);
            }
          }
          return;
        }

        // Track `const r = sql.raw;`, `const idFn = sql.identifier;`, and `const exec = db.execute;`
        if (init.type === "MemberExpression") {
          const prop = getMemberPropertyName(init);
          const obj = unwrapExpression(init.object);
          const objName = obj?.type === "MemberExpression" ? getMemberPropertyName(obj) : getIdentifierName(obj);
          const local = getIdentifierName(node.id);
          if (local !== undefined) {
            if (objName !== undefined && sqlObjectAliases.has(objName)) {
              if (prop === "raw") sqlRawAliases.add(local);
              if (prop === "identifier") sqlIdentifierAliases.add(local);
            } else if (prop !== undefined && QUERY_SINK_METHODS.has(prop)) {
              querySinkAliases.add(local);
            }
          }
        }
      },
      CallExpression(node) {
        const firstArg = node.arguments?.[0];
        if (firstArg === undefined) return;

        // `sql.raw(text)`, `sql.raw.call(sql, text)` and `Reflect.apply(sql.raw, sql, [text])`.
        const invoked = invocationOf(node, context);
        const builder = builderOf(invoked.callee);
        if (builder !== undefined) {
          const [text] = invoked.args;
          if (text === undefined) return;
          const isOpen = builder === "unsafe" ? letsInputIn(builtText(text, context)) : isOpenText(text, context);
          if (!isOpen) return;
          reported.add(unwrapExpression(text) ?? text);
          context.report({ node, messageId: builder === "identifier" ? "dynamicIdentifier" : "dynamicRawSql" });
          return;
        }

        const callee = unwrapExpression(node.callee);
        if (callee?.type === "Identifier") {
          if (isQuerySinkCall(node)) checkInterpolatedArg(firstArg);
          return;
        }
        if (callee?.type !== "MemberExpression") return;
        const method = getMemberPropertyName(callee);
        const resolvedFirst = resolveConstExpr(firstArg, context) ?? firstArg;
        if (usesDrizzle && method === "execute" && isRawExecuteArgument(resolvedFirst, sqlTags)) {
          context.report({ node, messageId: "rawExecute" });
          return;
        }
        if (usesPgDriver && reportsDriverText(node, method ?? "", resolvedFirst)) return;
        if (isQuerySinkCall(node)) checkInterpolatedArg(firstArg);
        else if (STATEMENT_METHODS.has(method ?? "")) checkInterpolatedArg(firstArg, false);
      },
      NewExpression(node) {
        const query = node.arguments?.[0];
        if (query !== undefined && rowByRowClasses.has(getIdentifierName(node.callee) ?? ""))
          checkInterpolatedArg(query);
      },
      TemplateLiteral(node) {
        if ((node.expressions?.length ?? 0) === 0 || reported.has(node)) return;
        const parent = node.parent;
        if (parent?.type === "TaggedTemplateExpression") {
          // Only skip parameterized `sql` tags; non-SQL tags like `dedent` / `String.raw` still interpolate raw SQL.
          if (isSqlTaggedExpression(parent, sqlTags)) return;
          const grandParent = parent.parent;
          const insideSink =
            grandParent?.type === "CallExpression" &&
            grandParent.arguments?.[0] === parent &&
            isQuerySinkCall(grandParent);
          if (looksLikeSqlTemplate(node, insideSink, context)) {
            context.report({ node: parent, messageId: "interpolatedSql" });
          }
          return;
        }

        if (parent?.type === "CallExpression" && parent.arguments?.[0] === node && isRawCall(parent)) {
          return;
        }

        const insideSink =
          parent?.type === "CallExpression" && parent.arguments?.[0] === node && isQuerySinkCall(parent);

        if (!insideSink && isNonSqlMessageContext(node)) {
          return;
        }

        if (looksLikeSqlTemplate(node, insideSink, context)) {
          reported.add(node);
          context.report({ node, messageId: "interpolatedSql" });
        }
      },
    };
  },
};
