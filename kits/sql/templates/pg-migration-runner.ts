/**
 * Copy-and-adapt runner for a Drizzle migration marked `-- coding-kit: no-transaction`, which Drizzle's own migrator
 * can't run. It gives each statement the limits that it needs, and fails with an error that shows no row's value.
 *
 * `-c` options or the role's settings must set the connection's own `lock_timeout` and `statement_timeout`, such as 2 s
 * and 15 s. RESET goes back to those, and would drop limits that a `SET` made after connecting.
 */

/** The `transaction_timeout` of the application's role. A concurrent index statement waits for older transactions. */
const APP_TRANSACTION_TIMEOUT_MS = 10_000;

/** Longer than your longest scan or index build. A build that it cuts off leaves an INVALID index. */
const STATEMENT_TIMEOUT = "10min";

const SET_STATEMENT_TIMEOUT = `SET statement_timeout = '${STATEMENT_TIMEOUT}'`;
const SET_LOCK_TIMEOUT = `SET lock_timeout = '${String(APP_TRANSACTION_TIMEOUT_MS + 5000)}ms'`;
const RESET_LIMITS = ["RESET statement_timeout", "RESET lock_timeout"];

/** One direct connection, such as a `Client` of `pg`. A `Pool` or a transaction pooler loses what `SET` did. */
export interface Session {
  readonly query: (sql: string) => Promise<unknown>;
}

export type StatementKind = "validate-constraint" | "concurrent-index" | "other";

/** What the runner was doing. After `reset-limits` or `record` alone, the statement ran and the history lacks it. */
export type MigrationPhase = "set-limits" | "statement" | "reset-limits" | "record";

/** The fields of an error that name code and objects, and never hold a row's value. */
export interface SafePgErrorMeta {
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

/** The statement with no comment before it, `q` for each quoted name, and one space between words. */
function shapeOf(statement: string): string {
  return statement
    .replace(/^(?:\s|--.*\n|\/\*[\s\S]*?\*\/)+/, "")
    .replaceAll(/"(?:[^"]|"")*"/g, "q")
    .replaceAll(/\s+/g, " ")
    .trim();
}

function isConcurrentBuild(statement: string): boolean {
  return /^CREATE (?:UNIQUE )?INDEX CONCURRENTLY\b/i.test(shapeOf(statement));
}

/** An `ALTER TABLE` that does more than validate is `other`: it can block the table, so it must not run for long. */
export function classifyStatement(statement: string): StatementKind {
  const shape = shapeOf(statement);
  if (/^ALTER TABLE (?:IF EXISTS )?(?:ONLY )?[\w$.]+ VALIDATE CONSTRAINT [\w$]+ ?;?$/i.test(shape)) {
    return "validate-constraint";
  }
  return isConcurrentBuild(statement) || /^DROP INDEX CONCURRENTLY\b/i.test(shape) ? "concurrent-index" : "other";
}

/** The `SET` statements to run first. Another statement keeps the limits of the connection, or of its own file. */
export function limitsFor(statement: string): readonly string[] {
  switch (classifyStatement(statement)) {
    // Its lock blocks no read or write, and is taken once. Only the scan after it is long.
    case "validate-constraint":
      return [SET_STATEMENT_TIMEOUT];
    // It also waits for each older transaction, and lock_timeout limits each of those waits.
    case "concurrent-index":
      return [SET_STATEMENT_TIMEOUT, SET_LOCK_TIMEOUT];
    case "other":
      return [];
  }
}

/** Keeps the fields of `SafePgErrorMeta` and drops all else. In postgres.js, three are named `schema_name` and so on. */
export function extractSafePgErrorMeta(error: unknown, phase: MigrationPhase): SafePgErrorMeta {
  const fields: Readonly<Record<string, unknown>> = typeof error === "object" && error !== null ? { ...error } : {};
  const text = (name: string): string | undefined => {
    const value = fields[name];
    return typeof value === "string" ? value : undefined;
  };
  return {
    code: text("code"),
    routine: text("routine"),
    file: text("file"),
    line: text("line"),
    schema: text("schema"),
    table: text("table"),
    constraint: text("constraint"),
    phase,
  };
}

/** PlanetScale's `pg_strict` refused the statement. It uses the SQLSTATE of a lock timeout, 55P03, for some of these. */
export function isPgStrictRefusal(error: unknown): boolean {
  return extractSafePgErrorMeta(error, "statement").routine?.startsWith("pg_strict::") ?? false;
}

/**
 * Whether the same file can pass on a second try: its statement waited too long for a lock. What `pg_strict` refused
 * once, it refuses again. A concurrent build may leave an INVALID index, so drop that by hand first.
 */
export function shouldRetry(statements: readonly string[], error: MigrationError): boolean {
  const [failure, ...more] = error.failures;
  return (
    failure?.phase === "statement" &&
    failure.code === "55P03" &&
    !isPgStrictRefusal(failure) &&
    more.length === 0 &&
    !statements.some(isConcurrentBuild)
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

async function runStatements(session: Session, statements: readonly string[]): Promise<readonly SafePgErrorMeta[]> {
  for (const statement of statements) {
    const unset = await attempt("set-limits", async () => runAll(session, limitsFor(statement)));
    const failed = unset.length > 0 ? unset : await attempt("statement", async () => session.query(statement));
    if (failed.length > 0) return failed;
  }
  return [];
}

/**
 * Runs the statements of one marked file, one query each, and then `record`, which adds the file to Drizzle's history.
 * The file holds `SET` statements and one more, as the `no-transaction` check asks. The limits are reset once, after
 * it, also when it failed. When that fails too, the `MigrationError` names both, the statement's failure first.
 */
export async function runMigration(
  session: Session,
  statements: readonly string[],
  record: () => Promise<unknown>,
): Promise<void> {
  const failed = await runStatements(session, statements);
  const unreset = await attempt("reset-limits", async () => runAll(session, RESET_LIMITS));
  const failures = [...failed, ...unreset];
  if (failures.length === 0) failures.push(...(await attempt("record", record)));
  if (failures.length > 0) throw new MigrationError(failures);
}
