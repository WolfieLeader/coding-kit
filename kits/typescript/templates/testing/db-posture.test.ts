import { describe, expect, it } from "vitest";

/**
 * Copy-and-adapt PostgreSQL 18/19 runtime security & timezone posture contract.
 *
 * Verifies against the real application database connection that:
 * 1. Session timezone is UTC (prevents local-time drift on `timestamptz` formatting).
 * 2. The application role is NOT a superuser (`rolsuper = false`).
 * 3. The application role CANNOT bypass Row-Level Security (`rolbypassrls = false`).
 * 4. The application role does NOT hold `TRUNCATE`, `UPDATE` or `DELETE` privilege on critical append-only tables.
 *
 * It fails until `connect()` returns your database. With `drizzle-orm/postgres` and `setups/db.ts`, for example:
 *
 *   const pool = createPool(buildPgPoolConfig({ connectionString: env.DATABASE_URL, requireTls: true }));
 *   afterAll(() => pool.end());
 *   // Without `mode` a row is a list of values with no names.
 *   const query: SqlExecutor["query"] = async (sql, params = []) =>
 *     (await pool.query(sql, [...params], { mode: "object" })).rows;
 *
 * Then let `connect()` return `Promise.resolve({ query })`.
 */

export interface SqlExecutor {
  readonly query: (sql: string, params?: readonly unknown[]) => Promise<readonly Readonly<Record<string, unknown>>[]>;
}

/** The tables where a row stays as it was written. Name your own. */
const APPEND_ONLY_TABLES: readonly string[] = ["audit_events"];

/** What takes a row away or changes it. `has_table_privilege` misses an UPDATE that is granted on some columns only. */
const CHANGES = ["truncate", "update", "delete"] as const;
const CHANGES_SQL = `SELECT has_table_privilege(current_user, $1, 'TRUNCATE') AS truncate,
  has_any_column_privilege(current_user, $1, 'UPDATE') AS update,
  has_table_privilege(current_user, $1, 'DELETE') AS delete`;

/** Connects as the role that the app uses, and not as the owner of the tables or the one that runs migrations. */
function connect(): Promise<SqlExecutor> {
  throw new Error("This test has checked no database yet: make connect() return the one that your app uses.");
}

export interface DbPostureReport {
  readonly timezone: string;
  readonly currentRole: string;
  readonly isSuperuser: boolean;
  readonly bypassesRls: boolean;
  readonly changeable: readonly { readonly table: string; readonly privilege: string }[];
}

export async function inspectDbPosture(
  db: SqlExecutor,
  appendOnlyTables: readonly string[] = [],
): Promise<DbPostureReport> {
  const tzRows = await db.query("SELECT current_setting('TimeZone') AS tz");
  const roleRows = await db.query(
    "SELECT current_user AS role, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user",
  );

  const role = roleRows[0];
  if (role === undefined) {
    throw new Error("Could not resolve current_user in pg_roles");
  }

  const changeable: { readonly table: string; readonly privilege: string }[] = [];
  for (const table of appendOnlyTables) {
    const [answer] = await db.query(CHANGES_SQL, [table]);
    for (const change of CHANGES) {
      if (answer?.[change] !== false) changeable.push({ table, privilege: change.toUpperCase() });
    }
  }

  // Anything but a plain `false` counts as a privilege, so an answer nobody expected can't pass.
  return {
    timezone: String(tzRows[0]?.["tz"]),
    currentRole: String(role["role"]),
    isSuperuser: role["rolsuper"] !== false,
    bypassesRls: role["rolbypassrls"] !== false,
    changeable,
  };
}

export function assertSafeDbPosture(report: DbPostureReport): readonly string[] {
  const violations: string[] = [];
  if (report.timezone !== "UTC" && report.timezone !== "Etc/UTC") {
    violations.push(`Expected PostgreSQL session TimeZone to be UTC, got "${report.timezone}".`);
  }
  if (report.isSuperuser) {
    violations.push(`Application DB role "${report.currentRole}" must not have rolsuper = true.`);
  }
  if (report.bypassesRls) {
    violations.push(`Application DB role "${report.currentRole}" must not have rolbypassrls = true.`);
  }
  for (const { table, privilege } of report.changeable) {
    violations.push(`Application DB role "${report.currentRole}" must not have ${privilege} privilege on "${table}".`);
  }
  return violations;
}

describe("database runtime security & UTC posture", () => {
  it("holds for the role that the app connects as", async () => {
    const report = await inspectDbPosture(await connect(), APPEND_ONLY_TABLES);
    expect(assertSafeDbPosture(report)).toStrictEqual([]);
  });

  it("passes a least-privilege UTC role with no RLS bypass and no way to change append-only tables", async () => {
    const safeDb: SqlExecutor = {
      async query(sql) {
        if (sql.includes("TimeZone")) return [{ tz: "UTC" }];
        if (sql.includes("pg_roles")) return [{ role: "app_user", rolsuper: false, rolbypassrls: false }];
        return [{ truncate: false, update: false, delete: false }];
      },
    };
    const report = await inspectDbPosture(safeDb, ["audit_events", "ledger_entries"]);
    expect(assertSafeDbPosture(report)).toStrictEqual([]);
  });

  it("rejects non-UTC timezones, superuser/BYPASSRLS roles, and privileges to change append-only tables", async () => {
    const unsafeDb: SqlExecutor = {
      async query(sql) {
        if (sql.includes("TimeZone")) return [{ tz: "America/New_York" }];
        if (sql.includes("pg_roles")) return [{ role: "postgres", rolsuper: true, rolbypassrls: true }];
        return [{ truncate: true, update: true, delete: true }];
      },
    };
    const report = await inspectDbPosture(unsafeDb, ["audit_events"]);
    const violations = assertSafeDbPosture(report);
    expect(violations).toHaveLength(6);
    expect(violations[0]).toContain("UTC");
    expect(violations[1]).toContain("rolsuper");
    expect(violations[2]).toContain("rolbypassrls");
    expect(violations[3]).toContain("TRUNCATE");
    expect(violations[4]).toContain("UPDATE");
    expect(violations[5]).toContain("DELETE");
  });

  it.each(["truncate", "update", "delete"])("rejects a role that holds %s alone, and names the table", async (held) => {
    const db: SqlExecutor = {
      async query(sql, params) {
        if (sql.includes("TimeZone")) return [{ tz: "UTC" }];
        if (sql.includes("pg_roles")) return [{ role: "app_user", rolsuper: false, rolbypassrls: false }];
        const none = { truncate: false, update: false, delete: false };
        return [params?.[0] === "audit_events" ? { ...none, [held]: true } : none];
      },
    };
    const report = await inspectDbPosture(db, ["ledger_entries", "audit_events"]);
    expect(assertSafeDbPosture(report)).toStrictEqual([
      `Application DB role "app_user" must not have ${held.toUpperCase()} privilege on "audit_events".`,
    ]);
  });

  it("rejects an answer it can't read", async () => {
    const report = await inspectDbPosture({ query: async () => [{}] }, ["audit_events"]);
    expect(assertSafeDbPosture(report)).toHaveLength(6);
  });
});
