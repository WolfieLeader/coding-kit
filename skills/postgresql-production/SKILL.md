---
name: postgresql-production
description: Production PostgreSQL 18/19, Cloudflare D1, SQLite/Turso, and Drizzle 1.0 (rc.6+) discipline covering lock-safe migrations, multi-column indexes, row-level security, UTC posture, and transaction safety.
license: MIT
---

# PostgreSQL 18/19, D1/SQLite & Drizzle 1.0 Production Discipline

Mechanical checks enforce query safety (`coding-kit/drizzle-*`, `coding-kit/no-raw-sql-sinks`, `squawk`); this skill covers schema design, indexing, replication, and migration safety that linters cannot see alone.

## 1. Lock-Safe DDL, Indexes & PostgreSQL 19 Features

- Always set short `lock_timeout` (e.g., `2s`) and `statement_timeout` inside migrations so DDL never queues traffic indefinitely.
- Never add a `NOT NULL` column with a volatile default or rewrite a live table under `ACCESS EXCLUSIVE` lock:
  1. Add nullable column or `CHECK (...) NOT VALID`.
  2. Backfill in bounded batches.
  3. Run `ALTER TABLE ... VALIDATE CONSTRAINT ...` (takes `SHARE UPDATE EXCLUSIVE`, non-blocking for reads/writes).
- Always create indexes on live tables with `CREATE INDEX CONCURRENTLY` (use `goose` or non-transactional migration mode when `drizzle-kit`'s single-transaction runner cannot run `CONCURRENTLY`).
- **Multi-column & covering indexes:** order columns from equality predicates first, then range/sort columns (`(tenant_id, status, created_at DESC)`); add `INCLUDE (col)` for index-only scans when beneficial, and drop redundant left-prefix indexes because every extra index slows writes and vacuum.
- Index every foreign-key column explicitly — PostgreSQL does not auto-index referencing columns, causing sequential scans on parent deletes/updates.
- **PostgreSQL 19 (GA) capabilities to adopt:**
  - `REPACK (CONCURRENTLY)` for online bloat reclamation without `pg_repack`.
  - `WAIT FOR LSN` on read replicas for session-level read-your-writes consistency.
  - `pg_plan_advice` / `pg_stash_advice` to stabilize query plans without rewriting SQL.
  - Parallel index autovacuum, dynamic I/O workers, and default LZ4 TOAST compression.
  - Evaluate `pg_durable` when crash-proof Postgres-native durable workflows fit better than an external orchestrator.

## 2. Drizzle 1.0 (`1.0.0-rc.6`+) & Row-Level Security

- Use Drizzle 1.0 APIs only: `defineRelations()` (not removed `relations()`) and `pgTable.withRLS(...)` (not deprecated `.enableRLS()`).
- Always project explicit columns in `.select({ id: table.id, ... })` and pass `tx` (never outer `db`) inside `db.transaction(async (tx) => ...)`.
- Treat empty filter spreads as bugs: always pair dynamic `and(...filters)` with a fixed predicate (e.g. `eq(table.tenantId, tenantId)`).

## 3. Runtime & UTC Security Posture

- Store all timestamps in UTC (`timestamptz` in PostgreSQL; UTC ISO-8601 `...Z` or integer Unix ms in D1/SQLite) and enforce `TimeZone = 'UTC'` at the role/session level alongside `ENV TZ=UTC` in every container image.
- Application roles must have `rolsuper = false` and `rolbypassrls = false` (enforced by `templates/testing/db-posture.test.ts`).
- Always configure explicit TLS and bounded pool timeouts (`idleTimeoutMillis`, `connectionTimeoutMillis`, `max`).
- Inspect query plans with `EXPLAIN (ANALYZE, BUFFERS)` on realistic cardinalities before shipping hot-path queries.

## 4. Cloudflare D1 & SQLite / Turso (`drizzle-orm/d1`, `drizzle-orm/libsql`)

- **Cloudflare D1 read replication (Sessions API):** wrap `env.DB` with `const session = env.DB.withSession(incomingBookmark ?? "first-unconstrained")` (or `"first-primary"` after a mutation), pass `session` into `drizzle(session, { schema })`, and return `session.getBookmark()` to the client via cookie/header for read-your-writes consistency.
- **D1 transactions:** D1 does not support interactive SQL `BEGIN`/`COMMIT`; group atomic multi-statement writes with `db.batch([...])`. Never pair D1 global read replication with Smart Placement.
- **SQLite / Turso (`@libsql/client`):** enable `PRAGMA foreign_keys = ON`, `PRAGMA journal_mode = WAL`, and a bounded `PRAGMA busy_timeout`; declare `STRICT` tables so SQLite enforces column types instead of silent type affinity coercion.
