import { describe, expect, it } from "vitest";

/**
 * Copy-and-adapt PostgreSQL 18/19 runtime security & timezone posture contract.
 *
 * Verifies against the real application database connection that:
 * 1. Session timezone is UTC (prevents local-time drift on `timestamptz` formatting).
 * 2. The application role is NOT a superuser (`rolsuper = false`).
 * 3. The application role CANNOT bypass Row-Level Security (`rolbypassrls = false`).
 * 4. The application role does NOT hold `TRUNCATE` privilege on critical append-only tables.
 *
 * It fails until `connect()` returns your database. With `pg`, for example:
 *
 *   const pool = new Pool({ connectionString: env.DATABASE_URL });
 *   return { query: async (sql, params = []) => (await pool.query(sql, [...params])).rows };
 */

export interface SqlExecutor {
  readonly query: (sql: string, params?: readonly unknown[]) => Promise<readonly Readonly<Record<string, unknown>>[]>;
}

/** The tables that nothing may empty. Name your own. */
const APPEND_ONLY_TABLES: readonly string[] = ["audit_events"];

/** Connects as the role that the app uses, and not as the owner of the tables or the one that runs migrations. */
function connect(): Promise<SqlExecutor> {
  throw new Error("This test has checked no database yet: make connect() return the one that your app uses.");
}

export interface DbPostureReport {
  readonly timezone: string;
  readonly currentRole: string;
  readonly isSuperuser: boolean;
  readonly bypassesRls: boolean;
  readonly tablesWithTruncate: readonly string[];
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

  const tablesWithTruncate: string[] = [];
  for (const table of appendOnlyTables) {
    const privRows = await db.query("SELECT has_table_privilege(current_user, $1, 'TRUNCATE') AS can_truncate", [
      table,
    ]);
    if (privRows[0]?.["can_truncate"] !== false) {
      tablesWithTruncate.push(table);
    }
  }

  // Anything but a plain `false` counts as a privilege, so an answer nobody expected can't pass.
  return {
    timezone: String(tzRows[0]?.["tz"]),
    currentRole: String(role["role"]),
    isSuperuser: role["rolsuper"] !== false,
    bypassesRls: role["rolbypassrls"] !== false,
    tablesWithTruncate,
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
  for (const table of report.tablesWithTruncate) {
    violations.push(`Application DB role "${report.currentRole}" must not have TRUNCATE privilege on "${table}".`);
  }
  return violations;
}

describe("database runtime security & UTC posture", () => {
  it("holds for the role that the app connects as", async () => {
    const report = await inspectDbPosture(await connect(), APPEND_ONLY_TABLES);
    expect(assertSafeDbPosture(report)).toStrictEqual([]);
  });

  it("passes a least-privilege UTC role with no RLS bypass and no TRUNCATE on append-only tables", async () => {
    const safeDb: SqlExecutor = {
      async query(sql) {
        if (sql.includes("TimeZone")) return [{ tz: "UTC" }];
        if (sql.includes("pg_roles")) return [{ role: "app_user", rolsuper: false, rolbypassrls: false }];
        return [{ can_truncate: false }];
      },
    };
    const report = await inspectDbPosture(safeDb, ["audit_events", "ledger_entries"]);
    expect(assertSafeDbPosture(report)).toStrictEqual([]);
  });

  it("rejects non-UTC timezones, superuser/BYPASSRLS roles, and TRUNCATE privileges on append-only tables", async () => {
    const unsafeDb: SqlExecutor = {
      async query(sql) {
        if (sql.includes("TimeZone")) return [{ tz: "America/New_York" }];
        if (sql.includes("pg_roles")) return [{ role: "postgres", rolsuper: true, rolbypassrls: true }];
        return [{ can_truncate: true }];
      },
    };
    const report = await inspectDbPosture(unsafeDb, ["audit_events"]);
    const violations = assertSafeDbPosture(report);
    expect(violations).toHaveLength(4);
    expect(violations[0]).toContain("UTC");
    expect(violations[1]).toContain("rolsuper");
    expect(violations[2]).toContain("rolbypassrls");
    expect(violations[3]).toContain("TRUNCATE");
  });

  it("rejects an answer it can't read", async () => {
    const report = await inspectDbPosture({ query: async () => [{}] }, ["audit_events"]);
    expect(assertSafeDbPosture(report)).toHaveLength(4);
  });
});
