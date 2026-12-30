import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Copy-and-adapt drift test: the database that the migrations build is the one that the Drizzle schema describes.
 *
 * `drizzle-kit generate` compares the schema with its own snapshot and never with the SQL, so a migration that somebody
 * edited by hand, or a snapshot that a merge got wrong, leaves the types of every query telling another story than the
 * database. This test builds one database from every `migration.sql`, one from `drizzle-kit export`, and compares what
 * PostgreSQL says of the two. It plants each kind of drift first, and fails unless the comparison sees it.
 *
 * It needs `psql`, and a PostgreSQL test server that `psql` finds by itself (PGHOST, PGPORT, PGUSER, PGPASSWORD), as a
 * role that may make databases. Never point it at a server with real data.
 *
 * Drizzle's schema holds no functions, triggers, grants or FORCE ROW LEVEL SECURITY, so nor does the comparison:
 * `roles.sql` checks the last two.
 */

/** The `out` folder of drizzle.config.ts, and the schemas its tables are in. */
const MIGRATIONS = "drizzle";
const CONFIG = "drizzle.config.ts";
const SCHEMAS = ["public"];

/** What both databases need first, such as the roles and extensions that a hosted server already has. */
const BEFORE_BOTH = "";

/** What a migration writes by hand and a default, index or policy of the schema uses, such as a function. */
const BEFORE_EXPORT = "";

const run = randomUUID().replaceAll("-", "");
const MIGRATED = `drift_migrated_${run}`;
const EXPORTED = `drift_exported_${run}`;

function psql(database: string, sql: string, ...options: readonly string[]): string {
  const pgOptions = `${process.env["PGOPTIONS"] ?? ""} -c client_min_messages=warning`.trim();
  return execFileSync("psql", ["-XqAt", "-v", "ON_ERROR_STOP=1", ...options, "-d", database, "-f", "-"], {
    input: sql,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, PGOPTIONS: pgOptions },
  });
}

/** Each migration in the order that Drizzle runs them, and whether its first line takes it out of the transaction. */
function migrations(): { readonly sql: string; readonly marked: boolean }[] {
  return readdirSync(MIGRATIONS)
    .map((name) => join(MIGRATIONS, name, "migration.sql"))
    .filter((file) => existsSync(file))
    .toSorted()
    .map((file) => {
      const sql = readFileSync(file, "utf8");
      return { sql, marked: /^-- (?:coding-kit|squawk): no-transaction\s*$/mu.exec(sql)?.index === 0 };
    });
}

/**
 * What PostgreSQL says of the schemas, by name, so the order of columns is no drift. A NOT NULL counts as part of its
 * column, whatever PostgreSQL 18 named its constraint, and so does a generated column, whether STORED or VIRTUAL, which
 * drizzle-kit cannot write.
 */
const CATALOG = `
WITH relations AS (
  SELECT c.oid, c.relkind, c.relrowsecurity, c.reloptions, format('%I.%I', n.nspname, c.relname) AS name
  FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
  WHERE n.nspname = ANY (string_to_array('${SCHEMAS.join(",")}', ',')) AND c.relkind IN ('r', 'p', 'v', 'm')
),
facts (name, fact) AS (
  SELECT name, CASE WHEN relkind IN ('v', 'm') THEN pg_get_viewdef(oid) || coalesce(reloptions::text, '')
                    ELSE 'table, row security ' || relrowsecurity END
  FROM relations
  UNION ALL
  SELECT format('%s column %I', name, a.attname), concat_ws(' ',
    format_type(a.atttypid, a.atttypmod),
    CASE WHEN a.attcollation <> t.typcollation THEN 'COLLATE ' || a.attcollation::regcollation END,
    CASE WHEN a.attnotnull THEN 'NOT NULL' END,
    CASE WHEN a.attidentity <> '' THEN 'IDENTITY ' || a.attidentity::text END,
    CASE WHEN a.attgenerated <> '' THEN 'GENERATED' WHEN d.oid IS NOT NULL THEN 'DEFAULT' END,
    pg_get_expr(d.adbin, d.adrelid))
  FROM relations
  JOIN pg_attribute AS a ON a.attrelid = relations.oid AND a.attnum > 0 AND NOT a.attisdropped
  JOIN pg_type AS t ON t.oid = a.atttypid
  LEFT JOIN pg_attrdef AS d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
  UNION ALL
  SELECT format('%s constraint %I', name, k.conname), pg_get_constraintdef(k.oid)
  FROM relations JOIN pg_constraint AS k ON k.conrelid = relations.oid WHERE k.contype <> 'n' OR NOT k.convalidated
  UNION ALL
  SELECT format('%s index %s', name, i.indexrelid::regclass), pg_get_indexdef(i.indexrelid)
  FROM relations JOIN pg_index AS i ON i.indrelid = relations.oid
  UNION ALL
  SELECT format('%s policy %I', name, p.polname), concat_ws(' ', p.polcmd, p.polpermissive,
    (SELECT string_agg(CASE role WHEN 0 THEN 'public' ELSE role::regrole::text END, ', ' ORDER BY role::regrole::text)
     FROM unnest(p.polroles) AS role),
    'USING', pg_get_expr(p.polqual, p.polrelid), 'CHECK', pg_get_expr(p.polwithcheck, p.polrelid))
  FROM relations JOIN pg_policy AS p ON p.polrelid = relations.oid
  UNION ALL
  SELECT format('enum %s', e.enumtypid::regtype), string_agg(e.enumlabel, ', ' ORDER BY e.enumsortorder)
  FROM pg_enum AS e JOIN pg_type AS t ON t.oid = e.enumtypid JOIN pg_namespace AS n ON n.oid = t.typnamespace
  WHERE n.nspname = ANY (string_to_array('${SCHEMAS.join(",")}', ','))
  GROUP BY e.enumtypid
  UNION ALL
  SELECT format('sequence %I.%I', n.nspname, c.relname), concat_ws(' ',
    s.seqtypid::regtype, 'START', s.seqstart, 'INCREMENT', s.seqincrement,
    'MIN', s.seqmin, 'MAX', s.seqmax, 'CACHE', s.seqcache, CASE WHEN s.seqcycle THEN 'CYCLE' ELSE 'NO CYCLE' END)
  FROM pg_class AS c
  JOIN pg_namespace AS n ON n.oid = c.relnamespace
  JOIN pg_sequence AS s ON s.seqrelid = c.oid
  WHERE n.nspname = ANY (string_to_array('${SCHEMAS.join(",")}', ',')) AND c.relkind = 'S'
)
SELECT coalesce(jsonb_object_agg(name, fact), '{}') FROM facts;
`;

/** The catalog of a database, after changes that it takes back. */
function catalog(database: string, changes = ""): unknown {
  const said = psql(database, `BEGIN;\nSET LOCAL search_path = '';\n${changes}\n${CATALOG}\nROLLBACK;\n`);
  return JSON.parse(said);
}

beforeAll(() => {
  const built = migrations();
  if (built.length === 0) {
    throw new Error(`No migration.sql under ${MIGRATIONS}: set MIGRATIONS to the \`out\` folder of ${CONFIG}.`);
  }

  psql("postgres", `CREATE DATABASE ${MIGRATED};\nCREATE DATABASE ${EXPORTED};\n`);

  psql(MIGRATED, BEFORE_BOTH);
  for (const { sql, marked } of built) {
    psql(MIGRATED, sql, ...(marked ? [] : ["--single-transaction"]));
  }

  const exported = execFileSync(join("node_modules", ".bin", "drizzle-kit"), ["export", "--config", CONFIG], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  psql(EXPORTED, `${BEFORE_BOTH}\n${BEFORE_EXPORT}\n${exported}`);
}, 120_000);

afterAll(() => {
  psql(
    "postgres",
    `DROP DATABASE IF EXISTS ${MIGRATED} WITH (FORCE);\nDROP DATABASE IF EXISTS ${EXPORTED} WITH (FORCE);\n`,
  );
});

describe("Drizzle schema drift", () => {
  const planted = `${SCHEMAS[0] ?? "public"}.kit_planted`;
  const table = `CREATE TABLE ${planted} (id bigint, note text);`;

  it.each([
    ["a table", `CREATE TABLE ${planted}_too (id bigint);`],
    ["a column", `ALTER TABLE ${planted} ADD COLUMN more text;`],
    ["a type", `ALTER TABLE ${planted} ALTER COLUMN id TYPE integer;`],
    ["a collation", `ALTER TABLE ${planted} ALTER COLUMN note TYPE text COLLATE "C";`],
    ["a NOT NULL", `ALTER TABLE ${planted} ALTER COLUMN id SET NOT NULL;`],
    ["a default", `ALTER TABLE ${planted} ALTER COLUMN note SET DEFAULT 'none';`],
    ["a constraint", `ALTER TABLE ${planted} ADD CONSTRAINT positive CHECK (id > 0);`],
    ["an index", `CREATE INDEX ON ${planted} (note) WHERE id > 0;`],
    ["row security", `ALTER TABLE ${planted} ENABLE ROW LEVEL SECURITY;`],
    ["a policy", `CREATE POLICY own ON ${planted} USING (id = 1);`],
    ["an enum", `CREATE TYPE ${planted}_kind AS ENUM ('open');`],
    ["a sequence", `CREATE SEQUENCE ${planted}_seq INCREMENT BY 2;`],
    ["a view", `CREATE VIEW ${planted}_view AS SELECT 1 AS n;`],
  ])("sees %s that only one database has", (_kind, drift) => {
    expect(catalog(EXPORTED, `${table}\n${drift}`)).not.toStrictEqual(catalog(EXPORTED, table));
  });

  it("sees an unvalidated NOT NULL constraint against a validated one", () => {
    const validated = `${table}\nALTER TABLE ${planted} ALTER COLUMN note SET NOT NULL;`;
    const notValid = `${table}\nALTER TABLE ${planted} ADD CONSTRAINT note_nn NOT NULL note NOT VALID;`;
    expect(catalog(EXPORTED, notValid)).not.toStrictEqual(catalog(EXPORTED, validated));
  });

  it("finds none: the migrations build what the schema describes", () => {
    expect(catalog(MIGRATED)).toStrictEqual(catalog(EXPORTED));
  });
});
