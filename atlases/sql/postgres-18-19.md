# PostgreSQL 18 and 19

What PostgreSQL 18 and 19 change about how agents write schema, migrations and queries; how squawk v2.75.0, Drizzle 1.0.0-rc.6 and sqlc v1.31.1 handle it; and which release managed services offer. Snapshot: 2026-12-15.

| | |
| --- | --- |
| ✅ | The kit lints every project as PostgreSQL 18, which is what RDS, Cloud SQL, PlanetScale and Hyperdrive run in production, unless `PG_VERSION` says 19, so squawk's `prefer-repack` never recommends a command 18 doesn't have. |
| ⚠️ | Drizzle 1.0.0-rc.6 can't express four of the new features (virtual generated columns, `RETURNING old/new`, `uuidv7()` as a helper, temporal keys). sqlc v1.31.1 uses a PostgreSQL 17 parser and rejects 18 syntax. |
| ✅ | squawk v2.75.0 accepts `pg_version` 18, 19 and higher, parses all the new syntax tested, and handles the 18 `NOT NULL ... NOT VALID` pattern. |

Legend: ✅ fine · 🔧 small fix · ⚠️ needs a decision · 🛑 blocks · 🐛 bug

**Since then (2026-12-24):** sqlc v1.32.0 replaced `pg_query_go` with [oliphant](https://github.com/sqlc-dev/oliphant/tree/v0.2.1) v0.2.1, PostgreSQL 18's parser ([#4561](https://github.com/sqlc-dev/sqlc/pull/4561), [#4562](https://github.com/sqlc-dev/sqlc/pull/4562)). Run: it compiles `RETURNING OLD/NEW`, `VIRTUAL`, `WITHOUT OVERLAPS`, `PERIOD`, `NOT ENFORCED` and `NOT NULL ... NOT VALID`, still types bare `uuidv7()` as `any` (cast `uuidv7()::uuid` for `pgtype.UUID`), and still refuses 19's `ON CONFLICT DO SELECT` and `REPACK`. What this page says of sqlc is about v1.31.1.

## Versions

[postgresql.org/support/versioning](https://www.postgresql.org/support/versioning/) on 2026-12-15:

| Major | Current minor | First release | Final release |
| --- | --- | --- | --- |
| 19 | 19.0 | November 19, 2026 | November 19, 2031 |
| 18 | 18.7 | September 25, 2025 | November 14, 2030 |

18.5 "was never released, due to a regression discovered post-wrap" ([18.6 notes](https://www.postgresql.org/docs/18/release-18-6.html)). 19 has no minor release yet.

## Method

- The release notes for [18](https://www.postgresql.org/docs/18/release-18.html), [19](https://www.postgresql.org/docs/19/release-19.html) and each 18.x minor were read as text. Docs links are pinned to the major version where the feature landed.
- squawk v2.75.0 (the kit's pin at the snapshot) was **run** on small SQL files with `--pg-version 17`, `18` and `19`, with default rules and once with `--assume-in-transaction`. Source read at the tag.
- sqlc v1.31.1 (the kit's pin at the snapshot) was **run** with `sqlc compile` and `sqlc generate` on small projects, with no database.
- Drizzle 1.0.0-rc.6 was read at tag `v1.0.0-rc.6`, not run.
- Managed-service pages were fetched as text on 2026-12-15.

## What changes for agents

Kit impact uses these names: **squawk** (the `squawk` step and its rules), **history** (`check-migrations.sh`, which holds the order of the files), **sqlc** (the `sqlc` step), **template** (a project template or test the SQL kit could ship), **none**.

### Schema

| Change | In | Source | Agent should | Kit impact |
| --- | --- | --- | --- | --- |
| `uuidv7()`: "Generates a version 7 (time-ordered) UUID"; `uuidv4()` alias added | 18 | [functions-uuid](https://www.postgresql.org/docs/18/functions-uuid.html) | Use `uuid DEFAULT uuidv7()` for new tables' keys instead of `gen_random_uuid()` when insert order helps the index. `uuid_extract_timestamp()` "Extracts a `timestamp with time zone` from a UUID of version 1 or 7", so a v7 key exposes when the row was made: don't use it where that leaks. | **squawk** `adding-field-with-default` flags `ADD COLUMN ... DEFAULT uuidv7()` on an existing table as a rewrite (run). That's correct: `uuidv7` is `provolatile => 'v'` ([pg_proc.dat L9492-L9499](https://github.com/postgres/postgres/blob/REL_18_0/src/include/catalog/pg_proc.dat#L9492-L9499)). **template**: key column. |
| Virtual generated columns, and they're the default: "`VIRTUAL` is the default" | 18 | [CREATE TABLE](https://www.postgresql.org/docs/18/sql-createtable.html#SQL-CREATETABLE-PARMS-GENERATED-STORED) | Write `STORED` or `VIRTUAL` explicitly: 17 requires `STORED` ([17 CREATE TABLE](https://www.postgresql.org/docs/17/sql-createtable.html) shows only `GENERATED ALWAYS AS ( generation_expr ) STORED`), and on 18 the bare form means virtual. "Adding a virtual generated column never requires a rewrite" ([ALTER TABLE](https://www.postgresql.org/docs/18/sql-altertable.html)). Virtual columns can only use built-in functions and types, and "never have statistics". Extended statistics on them arrive in 19. | **squawk** keys `adding-field-with-default` on the version: no keyword means virtual from 18 ([adding_field_with_default.rs L75-L84](https://github.com/sbdchd/squawk/blob/v2.75.0/crates/squawk_linter/src/rules/adding_field_with_default.rs#L75-L84)). Run: a bare column is flagged on 17 (squawk reads it as stored) and not on 18 or 19; `STORED` is flagged on all three; `VIRTUAL` on none. Whether a virtual column can be indexed wasn't verified. |
| `NOT NULL` constraints are stored in `pg_constraint` and can be named; `ADD CONSTRAINT ... NOT NULL col NOT VALID`, then `VALIDATE CONSTRAINT` | 18 | [release 18, constraints](https://www.postgresql.org/docs/18/release-18.html#RELEASE-18-CONSTRAINTS); `NOT VALID` "is currently only allowed for foreign-key, `CHECK`, and not-null constraints" ([ALTER TABLE](https://www.postgresql.org/docs/18/sql-altertable.html)) | Make an existing column `NOT NULL` with `ADD CONSTRAINT <name> NOT NULL <col> NOT VALID` in one transaction and `VALIDATE CONSTRAINT <name>` in a later one, instead of the `CHECK (col IS NOT NULL)` workaround. | **squawk**: `constraint-missing-not-valid` flags a `NOT NULL` constraint added without `NOT VALID` on every version, so its advice is wrong on 17 (run; [constraint_missing_not_valid.rs L80-L97](https://github.com/sbdchd/squawk/blob/v2.75.0/crates/squawk_linter/src/rules/constraint_missing_not_valid.rs#L80-L97)). With `--assume-in-transaction`, `NOT VALID` plus `VALIDATE` in one file is flagged (run). `adding-not-nullable-field` still says "use a `check` constraint instead", and its docs mention only the version-12 `CHECK` path ([adding-not-nullable-field.md L6, L46](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/adding-not-nullable-field.md#L46)): **stale on 18**. |
| Temporal keys: `PRIMARY KEY`/`UNIQUE (..., col WITHOUT OVERLAPS)` and `FOREIGN KEY (..., PERIOD col)` | 18 | [CREATE TABLE](https://www.postgresql.org/docs/18/sql-createtable.html#SQL-CREATETABLE-PARMS-UNIQUE) | For history or booking tables, use them instead of a hand-written `EXCLUDE USING gist`. Such a key "behaves like `EXCLUDE USING GIST (id WITH =, valid_at WITH &&)`". Non-range key columns need `btree_gist` for ordinary types. | **squawk** parses both (run). No rule targets them. |
| `CHECK` and foreign keys can be `NOT ENFORCED`; 19 adds `ALTER CONSTRAINT ... [NOT] ENFORCED` for `CHECK` | 18, 19 | [release 18](https://www.postgresql.org/docs/18/release-18.html#RELEASE-18-CONSTRAINTS), [release 19](https://www.postgresql.org/docs/19/release-19.html#RELEASE-19-CONSTRAINTS) | Treat `NOT ENFORCED` as dropping a guarantee. `VALIDATE` on a `NOT ENFORCED` constraint throws an error. | **squawk** `ban-drop-constraint` flags `ALTER CONSTRAINT ... NOT ENFORCED` (run). |
| A primary/foreign key pair must use deterministic collations or the same nondeterministic one; otherwise a dump or `pg_upgrade` restore fails | 18 | [release 18, constraints](https://www.postgresql.org/docs/18/release-18.html#RELEASE-18-CONSTRAINTS) | Keep key columns on the default deterministic collation. | **template**: none of the tools checks it. |
| `RESTRICT` foreign-key violations report `SQLSTATE 23001` (`restrict_violation`), not `23503` | 18 | [release 18, migration](https://www.postgresql.org/docs/18/release-18.html#RELEASE-18-MIGRATION) | Error handling that matches `23503` must also match `23001`. | **none**: application code. |
| `AFTER` triggers run as the role that queued the event | 18 | same | Re-check `SECURITY` assumptions in triggers that change role mid-transaction. | **none** |
| `inet`/`cidr` default index opclasses move from `btree_gist` to GiST; `pg_upgrade` refuses clusters with the old ones | 19 | [release 19, migration](https://www.postgresql.org/docs/19/release-19.html#RELEASE-19-MIGRATION) | Don't create `btree_gist` indexes on `inet`/`cidr`. | **none** |
| Line breaks are disallowed in database, role and tablespace names | 19 | same | — | **none** |

### Migrations and operations

| Change | In | Source | Agent should | Kit impact |
| --- | --- | --- | --- | --- |
| `REPACK` replaces `VACUUM FULL` and `CLUSTER`; `REPACK (CONCURRENTLY)` avoids the `ACCESS EXCLUSIVE` lock | 19 | [REPACK](https://www.postgresql.org/docs/19/sql-repack.html) | On 19, use `REPACK (CONCURRENTLY)`. On 18 there is no `REPACK`. | **squawk** `prefer-repack` (on by default) fires only when `pg_version >= 19` ([prefer_repack.rs L60-L63](https://github.com/sbdchd/squawk/blob/v2.75.0/crates/squawk_linter/src/rules/prefer_repack.rs#L60-L63)). The kit's `check-migrations.sh` passes `--pg-version` from `PG_VERSION`, `18.0` when it is not set, and `--config /dev/null`, so squawk reads no `.squawk.toml` ([check-migrations.sh](../../kits/sql/scripts/check-migrations.sh): `PG_VERSION` and both `--pg-version` flags); a project that sets 19 before every database runs 19 is told to use a command it doesn't have. On 18, no squawk rule flags `VACUUM FULL` or `CLUSTER` (run). |
| `log_lock_waits` on by default | 19 | [runtime config](https://www.postgresql.org/docs/19/runtime-config-logging.html#GUC-LOG-LOCK-WAITS) | Lock waits longer than `deadlock_timeout` now show in the server log without setup. | **template**: on 18, set it, as one surveyed repo does ([repos.md](repos.md#typescript)). |
| `max_locks_per_transaction` default 64 → 128, and "settings must now be doubled to match their capacity in previous releases" | 19 | [release 19, migration](https://www.postgresql.org/docs/19/release-19.html#RELEASE-19-MIGRATION) | A tuned value carried over from 18 halves the capacity. | **none** |
| `pg_upgrade` keeps optimizer statistics, but not extended statistics | 18 | [pg_upgrade](https://www.postgresql.org/docs/18/pgupgrade.html) | After a major upgrade, run the regeneration it prints instead of a blanket `ANALYZE`. | **none** |
| `initdb` enables data checksums by default; `pg_upgrade` needs matching settings | 18 | [initdb](https://www.postgresql.org/docs/18/app-initdb.html) | A self-hosted 17 cluster without checksums needs `--no-data-checksums` on the new cluster to upgrade. | **none** |
| Asynchronous I/O (`io_method`); 19 scales the workers and replaces `io_workers` | 18, 19 | [release 18](https://www.postgresql.org/docs/18/release-18.html#RELEASE-18-PERFORMANCE), [release 19](https://www.postgresql.org/docs/19/release-19.html#RELEASE-19-MIGRATION) | Nothing in SQL. A config file that sets `io_workers` fails on 19. | **none** |
| JIT off by default: its "costing has been determined to be unreliable" | 19 | [release 19, migration](https://www.postgresql.org/docs/19/release-19.html#RELEASE-19-MIGRATION) | Analytical workloads must turn it on. On 18 it is on, also for a query inside a function, where `EXPLAIN` doesn't show it ([query plans](recurring-checks.md#9-query-plan-tests)). `ALTER FUNCTION ... SET jit = off` turns it off for one. | **template**: `query-plans-cost.sql` fails on a compiled query. |
| `standard_conforming_strings` always on; dumps made by older `pg_dump` with it off won't load | 19 | same | Never write `\` escapes in plain string literals; use `E'...'`. | **none** |
| Minor-release `REINDEX` advice: `ltree` (18.2); GIN, `btree_gist`, `ltree` (18.6); `bpchar` btree, GIN, `gist_trgm_ops` (18.7) | 18.x | [18.2](https://www.postgresql.org/docs/18/release-18-2.html), [18.6](https://www.postgresql.org/docs/18/release-18-6.html), [18.7](https://www.postgresql.org/docs/18/release-18-7.html) | After updating, reindex the listed index kinds. 18.7: "users who have btree indexes on `bpchar` columns should `REINDEX` them", one more reason not to use `char(n)`. | **squawk** `ban-char-field` already flags `char(n)`. |
| `pgcrypto` PGP encryption silently fell back to XOR when OpenSSL rejected the cipher; now it fails | 18.6 | [18.6](https://www.postgresql.org/docs/18/release-18-6.html) | If data was encrypted with `pgp_sym_encrypt` under FIPS or without the legacy provider, check it. | **none** |
| `psql` skips the inline data of a failing `COPY ... FROM STDIN` | 18.6 | same | Test scripts that expect a failing `COPY` need a `\.` line. | **none** |

### Queries

| Change | In | Source | Agent should | Kit impact |
| --- | --- | --- | --- | --- |
| `RETURNING old.*, new.*` in `INSERT`, `UPDATE`, `DELETE`, `MERGE` | 18 | [Returning data](https://www.postgresql.org/docs/18/dml-returning.html) | Read the before and after values in one statement instead of a `SELECT` then `UPDATE`. | **sqlc** rejects it: `column "x" does not exist` (run). |
| `INSERT ... ON CONFLICT DO SELECT ... RETURNING` | 19 | [INSERT](https://www.postgresql.org/docs/19/sql-insert.html) | Use it for get-or-create instead of `ON CONFLICT DO UPDATE SET x = x`, which updates the row to return it. | **sqlc** rejects it: `syntax error at or near "SELECT"` (run). |
| B-tree skip scan: an index on `(x, y)` can serve `WHERE y = ...` when `x` has few distinct values | 18 | [Multicolumn indexes](https://www.postgresql.org/docs/18/indexes-multicolumn.html) | Before adding an index on a later column, check `EXPLAIN`: an existing multicolumn index may already serve it. The docs say skip scan is "generally only taken when there are so few distinct `x` values". | **template**: query-plan tests assert a named index; an `(x, y)` index can now satisfy them. |
| `EXPLAIN ANALYZE` includes `BUFFERS` automatically | 18 | [release 18, EXPLAIN](https://www.postgresql.org/docs/18/release-18.html#RELEASE-18-EXPLAIN) | Plan-test assertions that match the exact text of the output change. 19 adds `EXPLAIN (ANALYZE, IO)`. | **template**: plan tests. |
| `NOT IN` becomes an anti join when no NULLs are possible; more `LEFT JOIN`s become anti joins | 19 | [release 19, optimizer](https://www.postgresql.org/docs/19/release-19.html#RELEASE-19-OPTIMIZER) | The NULL trap the PostgreSQL wiki warns about remains: still prefer `NOT EXISTS`. | **none** |
| `json_array()` over no rows returns `[]`, not `NULL` | 19 | [release 19, migration](https://www.postgresql.org/docs/19/release-19.html#RELEASE-19-MIGRATION) | Code that tests for `NULL` breaks. | **none** |
| Time zone abbreviations: the session's zone is checked before `timezone_abbreviations` | 18 | [release 18, migration](https://www.postgresql.org/docs/18/release-18.html#RELEASE-18-MIGRATION) | Write offsets or full zone names, not abbreviations. | **none** |
| `COPY FROM` no longer treats `\.` as end of file in CSV | 18 | same | — | **none** |
| `IGNORE NULLS` in window functions; `bytea`↔`uuid` casts; `error_on_null()`; `COPY TO` JSON | 19 | [release 19](https://www.postgresql.org/docs/19/release-19.html#RELEASE-19-QUERY) | Available on 19 only. | **none** |

### Authentication and roles

| Change | In | Source | Agent should | Kit impact |
| --- | --- | --- | --- | --- |
| MD5 passwords deprecated: "will be removed in a future release"; `CREATE/ALTER ROLE` warns. In 19, a warning follows each successful MD5 login | 18, 19 | [Password authentication](https://www.postgresql.org/docs/18/auth-password.html), [release 19](https://www.postgresql.org/docs/19/release-19.html#RELEASE-19-MIGRATION) | Use SCRAM. Never write `PASSWORD 'md5...'` in a migration. | **template**: role posture test (`rolpassword` not `md5%`). **squawk**: `ban-alter-role-options` (kit-enabled) already flags `ALTER ROLE`. |
| OAuth authentication (`oauth` in `pg_hba.conf`, a validator library) | 18 | [OAuth authentication](https://www.postgresql.org/docs/18/auth-oauth.html) | Only with a validator module installed. Not a migration concern. | **none** |
| RADIUS removed | 19 | [release 19, migration](https://www.postgresql.org/docs/19/release-19.html#RELEASE-19-MIGRATION) | — | **none** |
| `GRANT`/`REVOKE ... GRANTED BY` | 19 | [release 19, utility](https://www.postgresql.org/docs/19/release-19.html#RELEASE-19-UTILITY) | — | **squawk** `ban-revoke` unchanged |

## squawk v2.75.0 on 18 and 19

- **`pg_version` takes any integer.** `FromStr` splits on dots and parses each part as `i32`, with no upper bound ([version.rs L99-L127](https://github.com/sbdchd/squawk/blob/v2.75.0/crates/squawk_linter/src/version.rs#L99-L127)). The default is 15.0 ([L37-L41](https://github.com/sbdchd/squawk/blob/v2.75.0/crates/squawk_linter/src/version.rs#L37-L41)). Run: `--pg-version 18`, `19` and `20` are accepted; `abc` fails with "Invalid number in version".
- **Rules that key on the version:** three.

| Rule | Gate | Source |
| --- | --- | --- |
| `adding-field-with-default` | non-volatile default safe from 11; a bare generated column counts as virtual from 18 | [adding_field_with_default.rs L82, L123, L139](https://github.com/sbdchd/squawk/blob/v2.75.0/crates/squawk_linter/src/rules/adding_field_with_default.rs#L75-L139) |
| `adding-not-nullable-field` | the `CHECK ... NOT VALID` then `SET NOT NULL` path is accepted from 12 | [adding_not_null_field.rs L51](https://github.com/sbdchd/squawk/blob/v2.75.0/crates/squawk_linter/src/rules/adding_not_null_field.rs#L51) |
| `prefer-repack` | only from 19 | [prefer_repack.rs L61](https://github.com/sbdchd/squawk/blob/v2.75.0/crates/squawk_linter/src/rules/prefer_repack.rs#L61) |

- **Wrong or stale on 18 and 19.**
  - `adding-not-nullable-field`: its help ("use a `check` constraint instead") and docs predate 18's `NOT NULL ... NOT VALID`.
  - `constraint-missing-not-valid`: recommends `NOT VALID` on a `NOT NULL` constraint on any version, which is a syntax error on 17 and earlier.
  - `prefer-repack`: right on 19, absent on 18, so `VACUUM FULL` and `CLUSTER` go unflagged on 18.
  - No rule checks that a statement exists in the target version: `VIRTUAL` on 17 passes (run).
- **Parses without error** (run): `WITHOUT OVERLAPS`, `PERIOD`, `RETURNING old.x, new.x`, `ON CONFLICT DO SELECT`, `ALTER CONSTRAINT ... NOT ENFORCED`, `REPACK (CONCURRENTLY)`, `NOT NULL ... NOT VALID`.

## Drizzle 1.0.0-rc.6 and sqlc v1.31.1

`drizzle-orm` 1.0.0-rc.6 (npm tag `rc`, `latest` is 0.45.4) and sqlc v1.31.1 (GitHub latest, 2026-04-22) are the newest releases.

| Feature | Drizzle 1.0.0-rc.6 | sqlc v1.31.1 |
| --- | --- | --- |
| `uuidv7()` | No helper: `defaultRandom()` writes `gen_random_uuid()` ([uuid.ts L17-L22](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/columns/uuid.ts#L17-L22)); `.default(sql\`uuidv7()\`)` passes the SQL through. Issue [#5721](https://github.com/drizzle-team/drizzle-orm/issues/5721) "Support generating default uuid v7" is open. | A schema default `uuidv7()` compiles. `SELECT uuidv7()` generates `interface{}`, not `uuid.UUID`: its catalog has `gen_random_uuid` and no `uuidv7` (run). |
| Virtual generated columns | No. `generatedAlwaysAs()` sets `mode: 'stored'` ([common.ts L342-L348](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/columns/common.ts#L342-L348)); the kit's schema allows `type: ['stored']` only ([ddl.ts L40-L43](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/ddl.ts#L40-L43)) and always writes `STORED` ([convertor.ts L160, L307](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/dialects/postgres/convertor.ts#L160)). Open: [#4074](https://github.com/drizzle-team/drizzle-orm/issues/4074), [#5244](https://github.com/drizzle-team/drizzle-orm/pull/5244). | `VIRTUAL` in the schema: `syntax error at or near "VIRTUAL"` (run). |
| `RETURNING old/new` | No: `returning()` takes the table's fields; no `old`/`new` in the query builders. Open: [#5109](https://github.com/drizzle-team/drizzle-orm/issues/5109), [#6568](https://github.com/drizzle-team/drizzle-orm/pull/6568). | Rejected (run). |
| `WITHOUT OVERLAPS`, `NOT NULL ... NOT VALID`, `ON CONFLICT DO SELECT` | No matches in `drizzle-orm/src/pg-core` | Each is a syntax error (run). |

**Why sqlc fails.** It parses with `pg_query_go` v6.2.2 ([go.mod L19](https://github.com/sqlc-dev/sqlc/blob/v1.31.1/go.mod#L19)), which reports parser version `170004`, PostgreSQL 17 ([README L47](https://github.com/pganalyze/pg_query_go/blob/v6.2.2/README.md#L47)). `pg_query_go` v18.1.0 exists. Issue [#4140](https://github.com/sqlc-dev/sqlc/issues/4140) "Failure to generate for Postgres 17.6 and 18.0" is open. A Go project on sqlc can use none of the 18 syntax in schema or queries, even with an 18 server.

## Managed services

| Service | 18 | 19 | Source |
| --- | --- | --- | --- |
| Amazon RDS | GA since 14 November 2025; 18.7 since 26 November 2026 | "PostgreSQL version 19.0 in the Amazon RDS Preview environment" | [release calendar](https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-release-calendar.html), [versions](https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/postgresql-versions.html) |
| Google Cloud SQL | "PostgreSQL 18 (default)", 18.6 | not listed | [database versions](https://cloud.google.com/sql/docs/db-versions) |
| Neon | default for new projects | supported; "doesn't support the Data API, Realtime, or data anonymization yet" | [version policy](https://neon.com/docs/postgresql/postgres-version-policy) (updated 2026-12-09) |
| Supabase | not offered | not offered | Image releases list `postgres17` 17.12, `postgres15` 15.20 and OrioleDB 17 ([postgres_release.yml L2-L5](https://github.com/supabase/postgres/blob/5bdae29846e2f6883554933de773197f68f9c179/ansible/postgres_release.yml#L2-L5)); the [upgrade guide](https://supabase.com/docs/guides/platform/upgrading) covers 15 and 17 only |
| PlanetScale Postgres | production (with 17) | "available as a preview release for testing" | [Postgres compatibility](https://planetscale.com/docs/postgres/postgres-compatibility) |
| Cloudflare Hyperdrive | supported | not listed: "Known supported versions `9.0` to `18.x`" | [supported databases](https://developers.cloudflare.com/hyperdrive/reference/supported-databases-and-features/) |

### `pg_strict` on PlanetScale

PlanetScale's [`pg_strict` page](https://planetscale.com/docs/postgres/extensions/pg_strict), read on 2027-01-02, lists two settings, `require_where_on_update` and `require_where_on_delete`, and says "We're actively expanding pg\_strict with additional safety checks". The public repository of that name has no check of DDL or timeouts ([spa5k/pg_strict at 190145c](https://github.com/spa5k/pg_strict/tree/190145cc8d3c06a6b57fd625ae452eb1861cffc4/src)).

A managed PostgreSQL 18.7 cluster with `shared_preload_libraries = 'pg_strict'` also checks the timeouts of DDL, before it runs (observed, reported 2027-01-01):

| Statement | `lock_timeout` | `statement_timeout` | Result |
| --- | --- | --- | --- |
| `ALTER TABLE ... ADD COLUMN ...` | `2s`, set at startup | `15s`, set at startup | succeeded |
| `ALTER TABLE ... ADD CONSTRAINT ... CHECK (...) NOT VALID` | `2s`, set at startup | `15s`, set at startup | succeeded |
| `ALTER TABLE ... VALIDATE CONSTRAINT ...`, in no transaction | `10min`, set by the migration runner | `10min`, set by the migration runner | refused at once, with 0 ms of waiting on the server |

- **The error:** SQLSTATE `55P03` (`lock_not_available`), routine `pg_strict::checks::ddl::timeout::check`, at `timeout.rs:93`.
- **The same SQLSTATE as a lock timeout:** PostgreSQL 18.7 reports that one from `ProcessInterrupts`, at `postgres.c:3441` (run). Only `routine`, `file` and `line` tell the two apart once the message is gone.
- **Not seen in local tests:** the `postgres:18.7-alpine` Docker image has no `pg_strict` (run), so the same migration passes there and fails on PlanetScale.

## What needs 19

Allowed only when the project declares `pg_version = "19"` or higher. Each fails or behaves differently on 18:

| Feature | On 18 | Gate |
| --- | --- | --- |
| `REPACK`, `REPACK (CONCURRENTLY)` instead of `VACUUM FULL`/`CLUSTER` | command doesn't exist | squawk `prefer-repack` already keys on 19 ([prefer_repack.rs L61](https://github.com/sbdchd/squawk/blob/v2.75.0/crates/squawk_linter/src/rules/prefer_repack.rs#L61)) |
| `INSERT ... ON CONFLICT DO SELECT ... RETURNING` | syntax error | template and agent rule; sqlc can't parse it on any version (run) |
| `ALTER CONSTRAINT ... [NOT] ENFORCED` on a `CHECK` | foreign keys only | agent rule; squawk `ban-drop-constraint` flags it on both |
| `ALTER TABLE ... SET EXPRESSION` on a virtual column with a `CHECK` | refused | agent rule |
| Extended statistics on virtual generated columns | refused | agent rule |
| Window functions with `IGNORE NULLS` / `RESPECT NULLS` | syntax error | agent rule |
| `bytea`↔`uuid` casts, `error_on_null()`, `random(min, max)` on dates and timestamps, `base64url`/`base32hex` | missing | agent rule |
| `COPY TO ... (FORMAT json)`, `COPY FROM ... ON_ERROR SET_NULL`, several header lines | missing | agent rule |
| `GRANT`/`REVOKE ... GRANTED BY`; `WAIT` on standbys | missing | agent rule |
| Relying on `log_lock_waits` being on | off by default on 18 | template: set it on 18 |
| Relying on `json_array()` over no rows returning `[]` | returns `NULL` on 18 | agent rule: write code that handles both |

Behavior changes to plan for when a project moves to 19: `max_locks_per_transaction` capacity (double a tuned value), JIT off by default, `standard_conforming_strings` forced on, `io_workers` removed, `NOT IN` anti-join planning, `inet`/`cidr` index opclasses ([release 19, migration](https://www.postgresql.org/docs/19/release-19.html#RELEASE-19-MIGRATION)).

## Tooling to watch

- sqlc v1.31.1 parses PostgreSQL 17 syntax only. A Go project can't put 18 syntax in sqlc schema or query files until sqlc moves to `pg_query_go` v18 ([#4140](https://github.com/sqlc-dev/sqlc/issues/4140) is open). The server can still be 18 or 19. Since the snapshot, v1.32.0 parses 18's syntax ([oliphant](https://github.com/sqlc-dev/oliphant/tree/v0.2.1)).
- Drizzle 1.0.0-rc.6 has no helper for `uuidv7()`, virtual columns, `RETURNING old/new` or temporal keys. Use `sql` defaults or hand-written migrations ([#5721](https://github.com/drizzle-team/drizzle-orm/issues/5721), [#5244](https://github.com/drizzle-team/drizzle-orm/pull/5244), [#6568](https://github.com/drizzle-team/drizzle-orm/pull/6568) are open).

## Not checked

- Whether a virtual generated column can be indexed on 18 or 19 (not found in the pages read; no server was run).
- 19's features were read from the release notes and the docs for `REPACK`, `INSERT` and `log_lock_waits` only.
- Azure Database for PostgreSQL, Crunchy Bridge and other providers.
- Which timeouts `pg_strict`'s DDL check accepts. Nothing between `2s` and `10min` was tried, nor `0`, nor one of the two timeouts alone, nor an index statement.
