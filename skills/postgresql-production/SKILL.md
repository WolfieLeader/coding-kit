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
- Create indexes on live tables with `CREATE INDEX CONCURRENTLY` in a goose `-- +goose NO TRANSACTION` file (Go). Drizzle's migrator (TypeScript) runs every migration in one transaction, where `CONCURRENTLY` fails, so a Drizzle index build blocks writes on the table until it ends.
- **Schema & query craft:**
  - Prefer **`CHECK (status IN (...))`** (or a lookup table with a natural primary key) over PostgreSQL `ENUM` types, which cannot easily drop or reorder values in migrations.
  - Use **cursor (keyset) pagination** instead of `LIMIT`/`OFFSET` on large datasets.
  - Use **partial indexes** (`CREATE INDEX ... WHERE deleted_at IS NULL`) for soft-deleted or active subsets; avoid indexing low-cardinality booleans unless `EXPLAIN (ANALYZE, BUFFERS)` proves a win (every extra index adds write amplification and disk overhead).
  - **Multi-column & covering indexes:** order columns from equality predicates first, then range/sort columns (`(tenant_id, status, created_at DESC)`); add `INCLUDE (col)` for index-only scans when beneficial, rarely exceed **3 columns** in a single index unless queries are highly stylized, use multi-column indexes sparingly when single-column suffices, and drop redundant left-prefix indexes.
  - Index every foreign-key column explicitly — PostgreSQL does not auto-index referencing columns, causing sequential scans on parent deletes/updates.
  - **Views + RLS:** always create SQL Views with **`WITH (security_invoker = true)`** (enforced mechanically by `kits/sql` `view-security-invoker`) so they enforce caller RLS instead of bypassing it as the view owner. Never rely on RLS as the sole query filter — still include explicit `WHERE tenant_id = ...` predicates so the planner uses tenant indexes cleanly.
- **PostgreSQL 19 (GA) capabilities & upgrade checks:**
  - **`INSERT ... ON CONFLICT (...) DO SELECT` (and `DO SELECT FOR UPDATE`):** atomic single-statement get-or-create returning the existing row without the `DO UPDATE` dead-tuple write-amplification hack.
  - **`REPACK (CONCURRENTLY, ANALYZE)` (and `REPACK ... USING INDEX ...`):** online bloat reclamation (or online `CLUSTER` reordering) without `pg_repack`, refreshing planner stats in the same pass. **Operational hazards:** requires spare disk space for a full second copy of the table + indexes, requires a non-deferrable primary key or index-based replica identity, takes a brief final swap lock, and is **not MVCC-safe** for long-running older snapshots (which can see the rebuilt table as empty after swap).
  - **`WAIT FOR LSN`:** standby read-your-writes consistency — commit write, read primary `SELECT pg_current_wal_insert_lsn()`, then run `WAIT FOR LSN '<lsn>' WITH (TIMEOUT '5s')` on the standby before reading. Always set an explicit `TIMEOUT` so a lagging replica never stalls requests indefinitely.
  - **`pg_plan_advice` / `pg_stash_advice`:** `LOAD 'pg_plan_advice'` and inspect `EXPLAIN (COSTS OFF, PLAN_ADVICE)` — pin plans selectively *only* when `EXPLAIN (ANALYZE, BUFFERS)` proves the planner chose a bad plan.
  - **Logical replication & FDW:** logical replication is toggleable at `wal_level = replica` without restart and publications support sequence sync (still run an explicit refresh immediately before cutover); `postgres_fdw` supports `import_stats = true` + `ANALYZE` to pull remote planner stats without transferring rows.
  - **Performance & observability:** parallel index autovacuum, dynamic async I/O workers, eager aggregation before joins, faster `NOT IN` anti-joins, `GROUP BY ALL`, `EXPLAIN (ANALYZE, IO)` & `EXPLAIN (ANALYZE, WAL)` (full-page image bytes), `COPY ... TO ... (FORMAT json)` (`FORCE_ARRAY`), and `IGNORE NULLS` on window functions.
  - **PG 19 upgrade checklist:** `jit = off` is now the default; LZ4 replaces `pglz` for new TOAST values; MD5 login warnings & `radius` auth in `pg_hba.conf` removed; `pg_upgrade` rejects `btree_gist` (`gist_inet_ops`) indexes on `inet`/`cidr`; database/role/tablespace names forbid newlines.
  - **Optional self-hosted durable workflows:** `pg_durable` (currently preview; `amd64`-only `pg17` image) provides crash-proof SQL workflows (`df.start`/`df.signal`), but requires `shared_preload_libraries = 'pg_durable'` (unavailable on most managed PG hosts) and is overkill for single short transactions — keep `pg-boss` / Cloudflare Workflows / Temporal as the paved defaults.

## 2. Drizzle 1.0 (`1.0.0-rc.6`+) & Row-Level Security

- Use Drizzle 1.0 APIs only: `defineRelations()` (not removed `relations()`) and `pgTable.withRLS(...)` (not deprecated `.enableRLS()`).
- Always project explicit columns in `.select({ id: table.id, ... })` and pass `tx` (never outer `db`) inside `db.transaction(async (tx) => ...)`.
- Treat empty filter spreads as bugs: always pair dynamic `and(...filters)` with a fixed predicate (e.g. `eq(table.tenantId, tenantId)`).

## 3. Runtime & UTC Security Posture

- Store all timestamps in UTC (`timestamptz` in PostgreSQL; UTC ISO-8601 `...Z` or integer Unix ms in D1/SQLite) and enforce `TimeZone = 'UTC'` at the role/session level alongside `ENV TZ=UTC` in every container image.
- Application roles must have `rolsuper = false` and `rolbypassrls = false` (enforced by `templates/testing/db-posture.test.ts`).
- Always configure explicit TLS and bounded pool timeouts (`idleTimeoutMillis`, `connectionTimeoutMillis`, `max`).
- Inspect query plans with `EXPLAIN (ANALYZE, BUFFERS)` (or `EXPLAIN (ANALYZE, IO)` on PG 19) on realistic cardinalities before shipping hot-path queries. **Never run bare `EXPLAIN ANALYZE` on `UPDATE`/`DELETE` in production** (it executes the mutation — always wrap in `BEGIN; EXPLAIN ANALYZE ...; ROLLBACK;`).

## 4. Cloudflare D1 & SQLite / Turso (`drizzle-orm/d1`, `drizzle-orm/libsql`)

- **Cloudflare D1 read replication (Sessions API):** wrap `env.DB` with `const session = env.DB.withSession(incomingBookmark ?? "first-unconstrained")` (or `"first-primary"` after a mutation), pass `session` into `drizzle(session, { schema })`, and return `session.getBookmark()` to the client via cookie/header for read-your-writes consistency.
- **D1 transactions:** D1 does not support interactive SQL `BEGIN`/`COMMIT`; group atomic multi-statement writes with `db.batch([...])`. Never pair D1 global read replication with Smart Placement.
- **SQLite / Turso (`@libsql/client`):** enable `PRAGMA foreign_keys = ON`, `PRAGMA journal_mode = WAL`, and a bounded `PRAGMA busy_timeout`; declare `STRICT` tables so SQLite enforces column types instead of silent type affinity coercion.
