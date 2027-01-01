import { inspect } from "node:util";

import { describe, expect, it } from "vitest";

import {
  classifyStatement,
  extractSafePgErrorMeta,
  isPgStrictRefusal,
  limitsFor,
  MigrationError,
  type MigrationPhase,
  runMigration,
  shouldRetry,
} from "./pg-migration-runner.ts";

const VALIDATE = 'ALTER TABLE "orders" VALIDATE CONSTRAINT "orders_status_check";';
const BUILD = "CREATE INDEX CONCURRENTLY orders_account_idx ON orders (account_id);";
const DROP = "DROP INDEX CONCURRENTLY orders_account_idx;";
const RETRIED_BUILD = "CREATE INDEX CONCURRENTLY IF NOT EXISTS i ON orders (id);";

const contention = { code: "55P03", routine: "ProcessInterrupts", file: "postgres.c", line: "3441" };
const refusal = { code: "55P03", routine: "pg_strict::checks::ddl::timeout::check", file: "timeout.rs", line: "93" };

/** An error as `pg` throws it, with a row's value in each field that can hold one. */
function pgError(fields: Readonly<Record<string, string>>): Error {
  const leaks = { detail: "Failing row: secret", hint: "secret", where: "secret", internalQuery: "secret" };
  return Object.assign(new Error("value secret"), leaks, fields);
}

/** An error as Drizzle throws it: its message and two fields hold the parameters, and its cause is the driver's. */
function drizzleError(cause: Error): Error {
  const error = new Error("Failed query: insert\nparams: secret", { cause });
  return Object.assign(error, { name: "DrizzleQueryError", query: "secret", params: ["secret"] });
}

/** A connection that writes down each statement, and fails the ones named in `failing`. */
function connect(failing: Readonly<Record<string, Error>> = {}) {
  const ran: string[] = [];
  const query = async (sql: string): Promise<void> => {
    ran.push(sql);
    await Promise.resolve();
    if (failing[sql] !== undefined) throw failing[sql];
  };
  return { ran, session: { query }, record: async () => query("record") };
}

async function failureOf(statements: readonly string[], failing: Readonly<Record<string, Error>>) {
  const { ran, session, record } = connect(failing);
  const error: unknown = await runMigration(session, statements, record).catch((thrown: unknown) => thrown);
  if (!(error instanceof MigrationError)) throw new Error("expected a MigrationError");
  return { ran, error };
}

describe("classifyStatement", () => {
  it.each([
    VALIDATE,
    "alter table only shop.orders validate constraint c",
    'ALTER TABLE IF EXISTS "shop"."odd ""name"" ;"\n  VALIDATE CONSTRAINT "c" ;\n',
    `-- coding-kit: no-transaction\n/* checked */ ${VALIDATE}`,
    `-- coding-kit: no-transaction\r\n${VALIDATE} -- done`,
    'ALTER TABLE "odd -- /* name" /* it\'s "fine" */ VALIDATE -- "\n CONSTRAINT c',
  ])("reads %j as validate-constraint", (sql) => {
    expect(classifyStatement(sql)).toBe("validate-constraint");
  });

  it.each([
    BUILD,
    DROP,
    "create unique index concurrently if not exists i on t (a)",
    `-- coding-kit: no-transaction\n${BUILD}`,
    `-- coding-kit: no-transaction\r\n${RETRIED_BUILD}`,
    "CREATE INDEX /* x */ CONCURRENTLY i ON orders (id)",
    "CREATE INDEX -- x\n CONCURRENTLY i ON orders (id)",
    "/* a /* b */ c */ DROP INDEX/**/CONCURRENTLY i -- done",
  ])("reads %j as concurrent-index", (sql) => {
    expect(classifyStatement(sql)).toBe("concurrent-index");
  });

  // Each of these blocks reads or writes, so a long limit on it would stop the table for that long.
  it.each([
    "ALTER TABLE orders ADD CONSTRAINT c CHECK (id > 0) NOT VALID, VALIDATE CONSTRAINT c",
    "ALTER TABLE orders VALIDATE CONSTRAINT c, ADD COLUMN note text",
    "ALTER TABLE orders VALIDATE CONSTRAINT c; DROP TABLE orders",
    'ALTER TABLE "VALIDATE CONSTRAINT c" ADD COLUMN note text',
    "-- VALIDATE CONSTRAINT c\nALTER TABLE orders ADD COLUMN note text",
    'CREATE INDEX "CONCURRENTLY" ON orders (id)',
    "DROP INDEX orders_account_idx",
    "SET lock_timeout = '2s'",
  ])("reads %j as other", (sql) => {
    expect(classifyStatement(sql)).toBe("other");
  });
});

describe("limitsFor", () => {
  it("leaves lock_timeout alone for VALIDATE CONSTRAINT", () => {
    expect(limitsFor(["SET lock_timeout = '2s'", VALIDATE])).toStrictEqual(["SET statement_timeout = '10min'"]);
  });

  it.each([BUILD, DROP])("bounds lock_timeout just above the application's 10 s transactions for %j", (sql) => {
    expect(limitsFor([sql, "\n-- done\n"])).toStrictEqual([
      "SET statement_timeout = '10min'",
      "SET lock_timeout = '15000ms'",
    ]);
  });

  it("raises nothing for a file with another statement, which a long limit could let block a table", () => {
    expect(limitsFor(["ALTER TABLE orders ADD COLUMN note text"])).toStrictEqual([]);
    expect(limitsFor([VALIDATE, "ALTER TABLE orders ADD COLUMN note text"])).toStrictEqual([]);
  });
});

describe("runMigration", () => {
  // The example of the SQL kit's README, split at its breakpoints.
  it("sets its limits before the file's own, which win, then resets all and records the file", async () => {
    const file = [
      "-- coding-kit: no-transaction\nSET lock_timeout = '15s';\n",
      "\nSET statement_timeout = 0;\n",
      "\nCREATE INDEX CONCURRENTLY orders_account_idx ON orders (account_id);\n",
    ];
    const { ran, session, record } = connect();
    await runMigration(session, file, record);
    expect(ran).toStrictEqual([
      "SET statement_timeout = '10min'",
      "SET lock_timeout = '15000ms'",
      ...file,
      "RESET ALL",
      "record",
    ]);
  });

  it("resets the limits after a failed statement, and records nothing", async () => {
    const { ran, error } = await failureOf([VALIDATE, DROP], { [VALIDATE]: pgError(contention) });
    expect(ran.slice(-2)).toStrictEqual([VALIDATE, "RESET ALL"]);
    expect(error.failures).toStrictEqual([expect.objectContaining({ ...contention, phase: "statement" })]);
  });

  it("puts the statement's failure before the one of a RESET that fails too", async () => {
    const { error } = await failureOf([VALIDATE], {
      [VALIDATE]: pgError(refusal),
      "RESET ALL": pgError({ code: "ECONNRESET" }),
    });
    expect(error.failures.map(({ code, phase }) => [code, phase])).toStrictEqual([
      ["55P03", "statement"],
      ["ECONNRESET", "reset-limits"],
    ]);
  });

  it.each<[MigrationPhase, string]>([
    ["set-limits", "SET lock_timeout = '15000ms'"],
    ["statement", BUILD],
    ["reset-limits", "RESET ALL"],
    ["record", "record"],
  ])("names the phase %s", async (phase, sql) => {
    const { ran, error } = await failureOf([BUILD], { [sql]: pgError({ code: "57014" }) });
    expect(error.failures.map((failure) => failure.phase)).toStrictEqual([phase]);
    expect(ran.includes("record")).toBe(phase === "record");
  });

  it.each([
    ["the driver", pgError({ ...refusal, table: "orders" })],
    ["Drizzle", drizzleError(pgError({ ...refusal, table: "orders" }))],
  ])("throws an error that shows no row's value, however it is printed, for one of %s", async (_by, thrown) => {
    const { error } = await failureOf([VALIDATE], { [VALIDATE]: thrown });
    expect(error.message).toContain("pg_strict::checks::ddl::timeout::check");
    expect(`${inspect(error, { depth: null, showHidden: true })}${String(error.stack)}`).not.toContain("secret");
  });
});

describe("shouldRetry", () => {
  const failed = (fields: Readonly<Record<string, string>>, phase: MigrationPhase = "statement") =>
    extractSafePgErrorMeta(pgError(fields), phase);

  it.each([VALIDATE, DROP, `${VALIDATE} -- done`, "drop index /* a /* b */ c */ concurrently if exists i"])(
    "repeats %j after a wait for a lock",
    (sql) => {
      const file = ["-- coding-kit: no-transaction\r\nSET lock_timeout = '2s';", "SET app.note = '; --'", sql, "\n"];
      expect(shouldRetry(file, new MigrationError([failed(contention)]))).toBe(true);
    },
  );

  it("never repeats what pg_strict refused", () => {
    expect(isPgStrictRefusal(pgError(refusal))).toBe(true);
    expect(isPgStrictRefusal(pgError(contention))).toBe(false);
    expect(isPgStrictRefusal(undefined)).toBe(false);
    expect(shouldRetry([VALIDATE], new MigrationError([failed(refusal)]))).toBe(false);
  });

  // The first try may have left an INVALID index or half a detach, and a repeat could take that for finished work.
  it.each([
    BUILD,
    RETRIED_BUILD,
    `-- coding-kit: no-transaction\r\n${RETRIED_BUILD}`,
    "CREATE INDEX /* x */ CONCURRENTLY IF NOT EXISTS i ON orders (id)",
    "CREATE INDEX -- x\n CONCURRENTLY IF NOT EXISTS i ON orders (id)",
    "/* a /* b */ c */ CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS i ON orders (id)",
    "REINDEX INDEX CONCURRENTLY orders_account_idx",
    "REINDEX (CONCURRENTLY) TABLE orders",
    "ALTER TABLE orders DETACH PARTITION orders_2025 CONCURRENTLY",
    "ALTER TABLE orders ADD COLUMN note text",
    "SET app.note = '--'; ALTER TABLE orders ADD COLUMN note text",
    "SET app.note = E'\\'--'; ALTER TABLE orders ADD COLUMN note text",
    "SET app.note = $a$--$a$; ALTER TABLE orders ADD COLUMN note text",
  ])("never repeats %j", (sql) => {
    expect(shouldRetry(["SET lock_timeout = '2s'", sql], new MigrationError([failed(contention)]))).toBe(false);
  });

  it.each([
    ["another error", [failed({ code: "23514" })]],
    ["a statement that ran and was not recorded", [failed(contention, "record")]],
    ["a connection whose limits are still raised", [failed(contention), failed({}, "reset-limits")]],
  ])("does not repeat after %s", (_case, failures) => {
    expect(shouldRetry([VALIDATE], new MigrationError(failures))).toBe(false);
  });
});

describe("extractSafePgErrorMeta", () => {
  it("returns the nine safe fields, and no message or detail", () => {
    const named = { ...refusal, schema: "shop", table: "orders", constraint: "orders_status_check" };
    expect(extractSafePgErrorMeta(pgError({ ...named, column: "status" }), "statement")).toStrictEqual({
      ...named,
      name: "Error",
      phase: "statement",
    });
  });

  it("finds the error of PostgreSQL under those that wrap it", () => {
    const wrapped = (fields: Readonly<Record<string, string>>) => drizzleError(drizzleError(pgError(fields)));
    const lost = new MigrationError([extractSafePgErrorMeta(wrapped(contention), "statement")]);
    expect(lost.failures).toStrictEqual([extractSafePgErrorMeta(pgError(contention), "statement")]);
    expect(shouldRetry([VALIDATE], lost)).toBe(true);
    expect(isPgStrictRefusal(wrapped(refusal))).toBe(true);
  });

  it("names the innermost error when none has a code, and ends on a cause that is its own", () => {
    const loop = new TypeError("secret");
    loop.cause = loop;
    for (const error of [new TypeError("secret"), drizzleError(new TypeError("secret")), loop]) {
      expect(JSON.stringify(extractSafePgErrorMeta(error, "record"))).toBe('{"name":"TypeError","phase":"record"}');
    }
  });

  it.each([undefined, null, "secret", { code: { secret: 1 } }])("takes no text from %j", (error) => {
    expect(JSON.stringify(extractSafePgErrorMeta(error, "record"))).toBe('{"phase":"record"}');
  });
});
