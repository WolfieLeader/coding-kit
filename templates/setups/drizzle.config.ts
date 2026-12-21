// Copy-and-adapt Drizzle Kit 1.0 configuration for PostgreSQL 18 / 19.
//
// Migration discipline:
// - Lint every generated migration with `squawk` before committing.
// - Never edit a migration that has already been applied (enforce via `kits/sql/scripts/check-migrations.sh`).
// - Drizzle 1.0 applies pending migrations inside one transaction, where `CREATE INDEX CONCURRENTLY`
//   and other non-transactional DDL fail (`check-migrations.sh` reports them as `drizzle-transaction`),
//   so an index build blocks writes on its table until it ends. Run the migrator once per deploy.
//
// In your repo, wrap with `defineConfig` from "drizzle-kit":
//   import { defineConfig } from "drizzle-kit";

export const drizzleConfig = {
  dialect: "postgresql",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  strict: true,
  verbose: true,
  dbCredentials: {
    url: process.env["DATABASE_URL"] ?? "",
  },
} as const;

export default drizzleConfig;
