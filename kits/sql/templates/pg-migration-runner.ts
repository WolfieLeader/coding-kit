/**
 * Copy-and-adapt runner for a Drizzle migration marked `-- coding-kit: no-transaction`, which Drizzle's own migrator
 * can't run. It gives each file the limits that it needs, and fails with an error that shows no row's value.
 *
 * `-c` options or the role's settings must set the connection's own `lock_timeout` and `statement_timeout`, such as 2 s
 * and 15 s. `RESET ALL` goes back to those, and drops all that a `SET` changed after connecting. It keeps a `SET ROLE`.
 */

/** The `transaction_timeout` of the application's role. A concurrent index statement waits for older transactions. */
const APP_TRANSACTION_TIMEOUT_MS = 10_000;

/** Longer than your longest scan or index build. A build that it cuts off leaves an INVALID index. */
const STATEMENT_TIMEOUT = "10min";

const SET_STATEMENT_TIMEOUT = `SET statement_timeout = '${STATEMENT_TIMEOUT}'`;
const SET_LOCK_TIMEOUT = `SET lock_timeout = '${String(APP_TRANSACTION_TIMEOUT_MS + 5000)}ms'`;

/** One direct connection, such as a `Client` of `pg`. A `Pool` or a transaction pooler loses what `SET` did. */
export interface Session {
  readonly query: (sql: string) => Promise<unknown>;
}

export type StatementKind = "validate-constraint" | "concurrent-index" | "other";

/** What the runner was doing. After `reset-limits` or `record` alone, the statement ran and the history lacks it. */
export type MigrationPhase = "set-limits" | "statement" | "reset-limits" | "record";

/**
 * The fields of an error that name code and objects. In PostgreSQL's own errors they never hold a row's value. A
 * function can put one there, with `RAISE ... USING CONSTRAINT = value`.
 */
export interface SafePgErrorMeta {
  readonly name: string | undefined;
  readonly code: string | undefined;
  readonly routine: string | undefined;
  readonly file: string | undefined;
  readonly line: string | undefined;
  readonly schema: string | undefined;
  readonly table: string | undefined;
  readonly constraint: string | undefined;
  readonly phase: MigrationPhase;
}

/** What failed, first to last. It has no `cause`, because Node prints one with its `message` and `detail`. */
export class MigrationError extends Error {
  readonly failures: readonly SafePgErrorMeta[];

  constructor(failures: readonly SafePgErrorMeta[]) {
    super(`Migration failed: ${JSON.stringify(failures)}`);
    this.name = "MigrationError";
    this.failures = failures;
  }
}

/** What starts at a place in SQL: a comment, the start of a nested one, a quoted text or name, or one character. */
const IN_CODE =
  /--[^\r\n]*|\/\*|(?<![\w$])[eE]'(?:[^'\\]|\\[\s\S]|'')*'|'(?:[^']|'')*'|"(?:[^"]|"")*"|(?<![\w$])\$((?:[A-Za-z_]\w*)?)\$[\s\S]*?\$\1\$|[\s\S]/y;
const IN_COMMENT = /\/\*|\*\/|[\s\S]/y;

/** The statement with no comments, `q` for each quoted text or name, and one space between words. */
function shapeOf(statement: string): string {
  let shape = "";
  let depth = 0;
  for (let at = 0; at < statement.length;) {
    const token = depth > 0 ? IN_COMMENT : IN_CODE;
    token.lastIndex = at;
    const text = token.exec(statement)?.[0] ?? "";
    at = token.lastIndex;
    if (text === "/*") {
      depth += 1;
      shape += " ";
    } else if (depth > 0) {
      if (text === "*/") depth -= 1;
    } else if (text.startsWith("--")) {
      shape += " ";
    } else {
      shape += text.length > 1 ? "q" : text;
    }
  }
  return shape.replaceAll(/\s+/g, " ").trim();
}

// Each is one whole statement: a second one after a `;` matches none of them.
const SET_OR_NOTHING = /^(?:SET [^;]*)?;?$/i;
const VALIDATE = /^ALTER TABLE (?:IF EXISTS )?(?:ONLY )?[\w$.]+ VALIDATE CONSTRAINT [\w$]+ ?;?$/i;
const CONCURRENT_BUILD = /^CREATE (?:UNIQUE )?INDEX CONCURRENTLY [^;]*;?$/i;
const CONCURRENT_DROP = /^DROP INDEX CONCURRENTLY [^;]*;?$/i;

/** An `ALTER TABLE` that does more than validate is `other`: it can block the table, so it must not run for long. */
export function classifyStatement(statement: string): StatementKind {
  const shape = shapeOf(statement);
  if (VALIDATE.test(shape)) return "validate-constraint";
  return CONCURRENT_BUILD.test(shape) || CONCURRENT_DROP.test(shape) ? "concurrent-index" : "other";
}

/** The `SET` statements to run before a file. One with a statement of another kind keeps the connection's limits. */
export function limitsFor(statements: readonly string[]): readonly string[] {
  const kinds = new Set(statements.filter((sql) => !SET_OR_NOTHING.test(shapeOf(sql))).map(classifyStatement));
  if (kinds.has("other")) return [];
  // It also waits for each older transaction, and lock_timeout limits each of those waits.
  if (kinds.has("concurrent-index")) return [SET_STATEMENT_TIMEOUT, SET_LOCK_TIMEOUT];
  // Its locks block no read or write: SHARE UPDATE EXCLUSIVE, and for a foreign key ROW SHARE on the other table. It
  // takes them once, and only the scan after that is long.
  return kinds.has("validate-constraint") ? [SET_STATEMENT_TIMEOUT] : [];
}

function textOf(error: unknown, field: string): string | undefined {
  const value: unknown = typeof error === "object" && error !== null ? Reflect.get(error, field) : undefined;
  return typeof value === "string" ? value : undefined;
}

/** The first error with a `code` or a `routine`, or else the innermost. Drizzle has the driver's error as its `cause`. */
function sourceOf(error: unknown, depth = 0): unknown {
  const cause = typeof error === "object" && error !== null && "cause" in error ? error.cause : undefined;
  const found = textOf(error, "code") ?? textOf(error, "routine");
  if (found !== undefined || depth === 8 || typeof cause !== "object" || cause === null) return error;
  return sourceOf(cause, depth + 1);
}

/** Keeps the fields of `SafePgErrorMeta` and drops all else. In postgres.js, three are named `schema_name` and so on. */
export function extractSafePgErrorMeta(error: unknown, phase: MigrationPhase): SafePgErrorMeta {
  const source = sourceOf(error);
  return {
    name: textOf(source, "name"),
    code: textOf(source, "code"),
    routine: textOf(source, "routine"),
    file: textOf(source, "file"),
    line: textOf(source, "line"),
    schema: textOf(source, "schema"),
    table: textOf(source, "table"),
    constraint: textOf(source, "constraint"),
    phase,
  };
}

/** PlanetScale's `pg_strict` refused the statement. It uses the SQLSTATE of a lock timeout, 55P03, for some of these. */
export function isPgStrictRefusal(error: unknown): boolean {
  return extractSafePgErrorMeta(error, "statement").routine?.startsWith("pg_strict::") ?? false;
}

/**
 * Whether the same file can pass on a second try: its statement waited too long for a lock. What `pg_strict` refused
 * once, it refuses again. Only what leaves nothing half done is tried again. A concurrent build, for one, can leave an
 * INVALID index, which a repeat with `IF NOT EXISTS` takes for a finished one.
 */
export function shouldRetry(statements: readonly string[], error: MigrationError): boolean {
  const [failure, ...more] = error.failures;
  return (
    failure?.phase === "statement" &&
    failure.code === "55P03" &&
    !isPgStrictRefusal(failure) &&
    more.length === 0 &&
    statements
      .map(shapeOf)
      .every((shape) => SET_OR_NOTHING.test(shape) || VALIDATE.test(shape) || CONCURRENT_DROP.test(shape))
  );
}

async function attempt(phase: MigrationPhase, work: () => Promise<unknown>): Promise<readonly SafePgErrorMeta[]> {
  try {
    await work();
    return [];
  } catch (error) {
    return [extractSafePgErrorMeta(error, phase)];
  }
}

async function runAll(session: Session, statements: readonly string[]): Promise<void> {
  for (const statement of statements) {
    await session.query(statement);
  }
}

/**
 * Runs the statements of one marked file, one query each, and then `record`, which adds the file to Drizzle's history.
 * The file holds `SET` statements and one more, as the `no-transaction` check asks. The runner's limits go first, so a
 * `SET` in the file wins. All settings are reset after it, also when it failed. When that fails too, the
 * `MigrationError` names both, the statement's failure first.
 *
 * After a failure in `reset-limits`, close the connection and don't give it back to a pool: its limits may be raised.
 */
export async function runMigration(
  session: Session,
  statements: readonly string[],
  record: () => Promise<unknown>,
): Promise<void> {
  const unset = await attempt("set-limits", async () => runAll(session, limitsFor(statements)));
  const failures = [
    ...(unset.length > 0 ? unset : await attempt("statement", async () => runAll(session, statements))),
    ...(await attempt("reset-limits", async () => session.query("RESET ALL"))),
  ];
  if (failures.length === 0) failures.push(...(await attempt("record", record)));
  if (failures.length > 0) throw new MigrationError(failures);
}
