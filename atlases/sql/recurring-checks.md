# Recurring checks

What the 28 [surveyed repos](repos.md) and the [practitioners](practitioners.md) check again and again, grouped by the failure each check prevents. Each section ends with which [tools](tools.md) catch it and what the kit runs today.

"PostgreSQL docs" below means the version 19 manual, the current one on 2026-12-15.

## At a glance

| Check | Surveyed repos | Caught offline by | Needs a database |
| --- | ---: | --- | --- |
| [Lock-safe DDL](#1-lock-safe-ddl) | 17 | squawk, pgls, eugene `lint`, sqlfluff/sqruff `PG01`-`PG02`, strong_migrations, django-migration-linter | eugene `trace`, Atlas `migrate lint` |
| [Timeouts and retries](#2-timeouts-and-retries) | 6 | squawk `require-lock-timeout`, `require-statement-timeout`; eugene E9; pgls | — |
| [Expand and contract](#3-expand-and-contract) | 6 | squawk `renaming-*`, `ban-drop-*`; Atlas BC/DS codes; strong_migrations | — |
| [Order and immutability of applied migrations](#4-order-and-immutability-of-applied-migrations) | 7 | the kit's `check-migrations.sh`; `atlas migrate validate`; `drizzle-kit check` | — |
| [Down migrations](#5-down-migrations) | 4 | strong_migrations `check_down` | a test that runs down |
| [Schema drift](#6-schema-drift) | 7 | `drizzle-kit generate`, `makemigrations --check`, `sqlc verify` | most |
| [timestamptz and UTC](#7-timestamptz-and-utc) | 2 exclude the rule | squawk `prefer-timestamp-tz`; GitLab cop `datetime` | a test of the session time zone |
| [RLS and role posture](#8-rls-and-role-posture) | 0 assert role posture; 3 run pgTAP | pgls on policies in files | pgTAP, splinter, pgls database rules |
| [Query-plan tests](#9-query-plan-tests) | 2 | — | `EXPLAIN` tests; `sqlc vet` explain rules; pgTAP |
| [N+1 and query counts](#10-n1-and-query-counts) | 1 (GitLab, by its docs) | — | runtime counters |
| [Transaction scope](#11-transaction-scope) | 2 | squawk `transaction-nesting`, `--assume-in-transaction`; kit refusal of mixed files | — |
| [Query style](#12-query-style) | 3 | sqlfluff, sqruff | — |

## 1. Lock-safe DDL

**The failure.** A DDL statement waits for a strong lock; every query on that table queues behind it. "A transaction seeking either a table-level or row-level lock will wait indefinitely for conflicting locks to be released" ([PostgreSQL docs, explicit locking](https://www.postgresql.org/docs/19/explicit-locking.html)).

**Patterns and the PostgreSQL facts behind them.**

| Pattern | What the docs say |
| --- | --- |
| `CREATE INDEX CONCURRENTLY` | Plain `CREATE INDEX` takes `SHARE`, which blocks writes ([explicit locking](https://www.postgresql.org/docs/19/explicit-locking.html)). In a concurrent build "the index is actually entered as an 'invalid' index into the system catalogs in one transaction, then two table scans occur in two more transactions" ([CREATE INDEX](https://www.postgresql.org/docs/19/sql-createindex.html#SQL-CREATEINDEX-CONCURRENTLY)), and "a regular `CREATE INDEX` command can be performed within a transaction block, but `CREATE INDEX CONCURRENTLY` cannot" (same page, as quoted in the [picks atlas](../picks/data-and-infra.md#drizzle-kit-and-the-drizzle-migrator-100-rc6)). PrairieLearn's config: "These happen in a transaction, so they can't be concurrent." |
| `ADD CONSTRAINT ... NOT VALID`, then `VALIDATE CONSTRAINT` | `NOT VALID` "is currently only allowed for foreign-key, `CHECK`, and not-null constraints". Validation "acquires only a `SHARE UPDATE EXCLUSIVE` lock on the table being altered" ([ALTER TABLE](https://www.postgresql.org/docs/19/sql-altertable.html)). |
| `SET NOT NULL` through a valid `CHECK` | "if a valid `CHECK` constraint exists ... which proves no `NULL` can exist, then the table scan is skipped" ([ALTER TABLE](https://www.postgresql.org/docs/19/sql-altertable.html)). |
| `ADD COLUMN ... DEFAULT` | A non-volatile default is stored in metadata, "making the `ALTER TABLE` very fast even on large tables"; a volatile default, a stored generated column or an identity column "will cause the entire table and its indexes to be rewritten" ([ALTER TABLE](https://www.postgresql.org/docs/19/sql-altertable.html)). |

**Says / Actually.**

| Source says | Actually |
| --- | --- |
| "The standard form of `CREATE INDEX ...` acquires an `ACCESS EXCLUSIVE` lock" ([PayPal tech blog](https://medium.com/paypal-tech/postgresql-at-scale-database-schema-changes-without-downtime-20d3749ed680)) | It takes `SHARE`: "Acquired by `CREATE INDEX` (without `CONCURRENTLY`)" ([explicit locking](https://www.postgresql.org/docs/19/explicit-locking.html)). Reads continue; writes block. |
| `NOT VALID` means no blocking lock | GoCardless found the constraint still takes a brief `AccessExclusive` lock on both tables of a foreign key while it adds triggers ([GoCardless](https://gocardless.com/blog/zero-downtime-postgres-migrations-the-hard-parts), footnote 4). The lock is short but still queues behind long queries, so it still needs a lock timeout. |

**In surveyed repos.** squawk (7 repos), strong_migrations (4), GitLab's `add_concurrent_index` and `add_concurrent_foreign_key` cops, Sentry's safe schema editor, PostHog's risk analyzer, Sim's classifier, django-migration-linter's `CREATE_INDEX` codes (label-studio), Atlas (openmeter) and convoy's own check that keeps index operations out of transactional blocks: 17 of 28.

**What the kit runs.** `squawk` on migration files with 18 opt-in rules added ([squawk.yaml](../../kits/sql/squawk.yaml)) and `--assume-in-transaction` for goose Up sections.

## 2. Timeouts and retries

**The failure.** A DDL statement that waits for a lock blocks everything behind it while it waits. A lock timeout turns the wait into a failure.

- "DDL statements in migration sessions should always set `lock_timeout` to an appropriate value for the application; values of less than 2 seconds are common." "Postgres does not provide any mechanism by which such statements can be automatically retried." ([Xata](https://xata.io/blog/migrations-and-exclusive-locks))
- "you are not protected from system downtime ... [if you] don't use very low values of `lock_timeout` (or `statement_timeout`) ... and do not implement some kind of retry logic" ([postgres.ai, 2021-09-23](https://postgres.ai/blog/20210923-zero-downtime-postgres-schema-migrations-lock-timeout-and-retries)).
- GitLab retries with growing `lock_timeout` values: `with_lock_retries` ([migration style guide](https://docs.gitlab.com/development/migration_style_guide/)). Its production `statement_timeout` is `15s`, and helpers like `add_concurrent_index` turn it off for the index build.
- strong_migrations: `lock_timeout = 10.seconds`, `statement_timeout = 1.hour`, `lock_timeout_retries` ([README](https://github.com/ankane/strong_migrations/blob/v3.0.0/README.md#L1048-L1049)). rubygems.org uses the first two ([initializer](https://github.com/rubygems/rubygems.org/blob/45fb63cf529e9f08f093b1da5f443e86ff63eba1/config/initializers/strong_migrations.rb#L4-L17)).
- `statement_timeout` and `lock_timeout` "in `postgresql.conf` [are] not recommended because it would affect all sessions"; "if `statement_timeout` is nonzero, it is rather pointless to set `lock_timeout` to the same or larger value" ([runtime config](https://www.postgresql.org/docs/19/runtime-config-client.html)).

**In surveyed repos (6).** omnivore, kodiak and convoy keep squawk's timeout rules on; rubygems.org sets strong_migrations timeouts; formbricks sets `lock_timeout` in a migration; GitLab retries with `with_lock_retries`.

**Where the timeout lives is disputed.** squawk wants `SET lock_timeout` and `SET statement_timeout` in the file. Four of the five squawk configs turn one or both rules off ([repos.md](repos.md#squawk-configuration-across-the-five-configs)), with reasons in [§ excluded squawk rules](#excluded-squawk-rules): DependencyTrack sets them "once at connection init"; formbricks says "a global value can abort valid migrations". formbricks still writes `SET lock_timeout = '1s'` in a hand-written migration ([repos.md](repos.md#squawk-users)).

**What the kit runs.** squawk's two timeout rules are on by default and the kit does not exclude them.

## 3. Expand and contract

**The failure.** The new schema breaks the old code still running during a deploy, or the old schema breaks new code after a rollback.

- "New code and schemas be backward-compatible with live code and schemas" ([PayPal tech blog](https://medium.com/paypal-tech/postgresql-at-scale-database-schema-changes-without-downtime-20d3749ed680)). Prisma's guide names the pattern "expand and contract" ([Prisma Data Guide](https://www.prisma.io/dataguide/types/relational/expand-and-contract-pattern)).
- GitLab drops a column over three releases, first telling the model to ignore it ([avoiding downtime](https://docs.gitlab.com/development/database/avoiding_downtime_in_migrations/)). Sentry documents the same multi-step delete ([Sentry develop docs](https://develop.sentry.dev/backend/application-domains/database-migrations/)).
- **Post-deploy migrations.** Mastodon keeps 83 migrations in `db/post_migrate` and tests both orders ([repos.md](repos.md#rails)). GitLab limits post-deploy migrations to 10 minutes ([style guide](https://docs.gitlab.com/development/migration_style_guide/)). Sentry runs index creation as `is_post_deployment` because "creating the index could take longer than the migration statement timeout of 5s" ([Sentry develop docs](https://develop.sentry.dev/backend/application-domains/database-migrations/)).
- **In surveyed repos (6).** Mastodon, GitLab and Sentry split pre- and post-deploy migrations; Sim classifies statements; openmeter errors on Atlas `incompatible`; label-studio runs django-migration-linter's backward-incompatibility checks.
- **A classifier in CI.** Sim fails new migrations that drop or rename what live code reads, and accepts some only with `-- migration-safe: <reason>` ([repos.md](repos.md#typescript)).

**Tools.** squawk `renaming-column`, `renaming-table`, `ban-drop-column`, `ban-drop-table`, `adding-required-field`; Atlas BC101-BC102 and DS101-DS103; strong_migrations; django-migration-linter `DROP_*`, `RENAME_*`.

## 4. Order and immutability of applied migrations

**The failure.** An applied migration is edited, or two branches add migrations that run in a different order on each database.

| Check | Who |
| --- | --- |
| Applied files never change and new files sort after the base branch's last one | The kit's [check-migrations.sh](../../kits/sql/scripts/check-migrations.sh), by blob hash against the default branch |
| Checksum file of the directory; `migrate validate` | Atlas `atlas.sum` ([Atlas docs](https://atlasgo.io/concepts/migration-directory-integrity)): "a workflow that enforces a *linear history*"; openmeter also fails when `atlas.sum` changes other than by appending |
| Append-only journal | CapSoftware/Cap (Drizzle 0.x `_journal.json`); immich (`ORDER` file, `verify-order --append-only-from`) |
| Lock file of the latest migration per app | Sentry `migrations_lockfile.txt`: "If you have a conflict in this file, it means that someone has committed a migration ahead of you." |
| One head | discord/access fails on more than one Alembic head |
| Unique numbers | multica (duplicate numeric prefix, re-run on open PRs when main moves); coder renumbers with a script; GitLab: "The version must be unique across the repository, and hand-typed versions often collide" ([style guide](https://docs.gitlab.com/development/migration_style_guide/)) |
| Branch conflicts in snapshots | `drizzle-kit check` 1.0 fails on non-commuting branches ([tools.md](tools.md#drizzle-kit-check)) |
| Deleted migrations | PostHog lints deleted migration files |

GitLab also writes a SHA256 checksum file per migration into `db/schema_migrations` ([style guide](https://docs.gitlab.com/development/migration_style_guide/)).

## 5. Down migrations

**For.** GitLab: "Your migration must be reversible." Its `db:check-migrations` job "migrates and rolls back every new migration ... and checks that the schema returns to its previous state" ([style guide](https://docs.gitlab.com/development/migration_style_guide/)). coder keeps 659 `.down.sql` files and runs down in a test; discord/access runs `downgrade -1` then `upgrade head`; forem sets strong_migrations `check_down = true` ([repos.md](repos.md)).

**Against.** Atlas: "down migration files are actually a bad idea and should be actively avoided"; "I never applied them on a real environment"; reverting "will result in data loss for their users" ([Atlas blog, 2024-04-01](https://atlasgo.io/blog/2024/04/01/migrate-down)). Drizzle has no down migrations ([picks atlas](../picks/data-and-infra.md#2-migrations)).

**Count.** 4 of 28 check or test down migrations. The others write none, or none that CI runs.

## 6. Schema drift

**The failure.** The ORM schema, the generated queries or the database differ from the migration files.

- `makemigrations --check`: Sentry, PostHog, Zulip.
- `drizzle-kit generate` then fail on a new file: Sim. `alembic check`: discord/access. An Atlas diff: openmeter. `sqlc verify`: coder.
- Sentry applies migrations twice in a drift workflow.

All but `drizzle-kit generate` and `makemigrations --check --dry-run` need a database.

## 7. timestamptz and UTC

- The PostgreSQL wiki's "Don't Do This" (last edited 11 November 2026): "Don't use timestamp (without time zone)" and "Don't use timestamp (without time zone) to store UTC times" ([wiki](https://wiki.postgresql.org/wiki/Don%27t_Do_This#Don't_use_timestamp_(without_time_zone))).
- squawk `prefer-timestamp-tz` is on by default. Two of five configs exclude it: discord/access ("every timestamp column is a `NaiveUTCDateTime` (naive, holding UTC)") and formbricks ("Prisma DateTime fields generate TIMESTAMP(3) columns by design").
- GitLab has `datetime` and `timestamps` migration cops ([repos.md](repos.md#rails)).
- No surveyed public repo tests the session `TimeZone` in CI. The kit ships that test as [utc.sql](../../kits/sql/templates/utc.sql).
- Drizzle's `timestamp()` is `timestamp without time zone` unless `withTimezone: true` ([timestamp.ts L131-L136](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/columns/timestamp.ts#L131-L136)), and `integer()` is `integer` ([integer.ts L29-L30](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-orm/src/pg-core/columns/integer.ts#L29-L30)), so squawk's `prefer-timestamp-tz` and `prefer-bigint-over-int` fire on what they generate.

## 8. RLS and role posture

- "If no policy exists for the table, a default-deny policy is used"; "the table's owner is typically not subject to row security policies"; "Superusers and roles with the `BYPASSRLS` attribute always bypass the row security system" unless the owner sets `FORCE ROW LEVEL SECURITY` ([PostgreSQL docs, row security](https://www.postgresql.org/docs/19/ddl-rowsecurity.html)).
- Supabase: "Enable RLS on every table in an exposed schema"; `service_role` "bypasses RLS, so keep it server-side"; "Views bypass RLS by default because they are usually created with the `postgres` user"; wrap `auth.uid()` in `(select ...)` for performance ([Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)).
- Least privilege after incidents: Linear, "No user on the production databases should have `TRUNCATE` privileges"; Resend, "No accessible user role should have write privileges on the production database"; Cloudflare's outage started with a grant change ([incidents.md](incidents.md)).
- **Where the subselect goes.** Run on 2026-12-28, on 18.7 and 19.0: `count(*)` over 300,000 rows with an index on `account_id`, `jit` off, no parallel workers, best of 7. A subselect around a setting runs once (`InitPlan`). One around a column runs for each row (`SubPlan`), and no index serves it:

  | Policy | 18.7 | 19.0 | Plan |
  | --- | ---: | ---: | --- |
  | `current_setting('app.admin', true) = 'on' OR account_id = (…)` | 15.4 ms | 14.1 ms | reads the setting for each row |
  | `(SELECT current_setting('app.admin', true)) = 'on' OR account_id = (…)` | 7.1 ms | 5.8 ms | `InitPlan`, and a text comparison for each row |
  | `(SELECT current_setting('app.admin', true) = 'on') OR account_id = (…)` | 5.9 ms | 5.0 ms | `InitPlan`, and one boolean for each row |
  | `account_id = (SELECT current_setting('app.account_id')::bigint)` | 0.07 ms | 0.08 ms | `InitPlan`, then the index |
  | `(SELECT account_id = current_setting('app.account_id')::bigint)` | 33.6 ms | 27.3 ms | 300,000 `SubPlan` runs |

  The first three read the whole table: a flag joined with `OR` keeps the index from serving the other half.
- **Tools.** pgTAP `policies_are()`, `policy_roles_are()`, `policy_cmd_is()`, `table_privs_are()`, `is_superuser()`; splinter 0007, 0008, 0010, 0011; pgspot PS003-PS004 for `SECURITY DEFINER` without a safe `search_path`. supabase/dbdev runs pgTAP in CI.
- No surveyed repo asserts in CI that its runtime role lacks `BYPASSRLS` or owner rights.

## 9. Query-plan tests

- forem and zammad set `SET LOCAL enable_seqscan = off` in a test and assert that `EXPLAIN` names an index ([repos.md](repos.md#rails)). Code search finds 13,472 files with that string.
- `sqlc vet` rules can read `postgresql.explain`, for example `node_type == 'Seq Scan'`, with a database configured ([tools.md](tools.md#sqlc-vet)).
- pgTAP `performs_ok()` and `performs_within()` time a query.
- `enable_seqscan = off` makes the planner avoid sequential scans when it can; it proves an index is usable, not that the planner picks it on real data.
- **`<>` and a B-tree index.** The planner considers one for `<`, `<=`, `=`, `>=` and `>` ([index types](https://www.postgresql.org/docs/18/indexes-types.html#INDEXES-TYPES-BTREE)). A partial index serves the rows that are left: "One major reason for using a partial index is to avoid indexing common values" ([partial indexes](https://www.postgresql.org/docs/18/indexes-partial.html)). Run on 2026-12-28, on 18.7 and 19.0, with 1% of 300,000 rows other than `done`: `WHERE kind <> 'done'` reads the whole table beside an index on `kind` (257 pages), also with `enable_seqscan = off`, and uses `(id) WHERE kind <> 'done'` (11 pages).
- **JIT in a plan.** "For short queries the added overhead of performing JIT compilation will often be higher than the time it can save" ([when to JIT](https://www.postgresql.org/docs/18/jit-decision.html)). `EXPLAIN (ANALYZE, FORMAT JSON)` returns an array, whose first item has a `JIT` object when the query was compiled.
- **JIT in a function.** Run on 2026-12-28, on 18.7 and 19.0: `EXPLAIN ANALYZE SELECT f()` shows one `Result` and no `JIT` while the query inside the PL/pgSQL function is compiled. `auto_explain.log_nested_statements`, which only a superuser sets ([auto_explain](https://www.postgresql.org/docs/18/auto-explain.html)), logs the inner plan. After `ALTER FUNCTION f() SET jit = off` that plan has no `JIT`. The planner no longer inlines a `LANGUAGE sql` function that has a `SET` ([wiki](https://wiki.postgresql.org/wiki/Inlining_of_SQL_functions)).

## 10. N+1 and query counts

- Rails defines it: a query for N records "can sometimes trigger N extra queries; one for each record"; `strict_loading` raises `ActiveRecord::StrictLoadingViolationError` on a lazy load ([Rails guides](https://guides.rubyonrails.org/active_record_querying.html#n-1-queries-problem)).
- GitLab: "Each controller, API endpoint and Sidekiq worker is allowed to execute up to 100 SQL queries"; tests fail above it; "Do not use `without_counting` to hide N+1 queries" ([query count limits](https://docs.gitlab.com/development/database/query_count_limits/)).
- No SQL linter catches N+1; it is a property of the code that runs queries. This atlas did not measure how many surveyed repos test query counts.

## 11. Transaction scope

- GitLab: "the transaction block should finish as fast as possible"; keep network requests, Sidekiq jobs and emails out of transactions ([transaction guidelines](https://docs.gitlab.com/development/database/transaction_guidelines/)). Migrations are "a single transaction" by default ([style guide](https://docs.gitlab.com/development/migration_style_guide/)).
- PostgreSQL: it is "a bad idea for applications to hold transactions open for long periods" ([explicit locking](https://www.postgresql.org/docs/19/explicit-locking.html)); `transaction_timeout` caps a whole transaction, and if it "is shorter or equal to `idle_in_transaction_session_timeout` or `statement_timeout` then the longer timeout is ignored" ([runtime config](https://www.postgresql.org/docs/19/runtime-config-client.html)).
- Migration runners differ: goose runs each file in its own transaction unless marked; Drizzle's migrator runs all pending migrations in one ([picks atlas](../picks/data-and-infra.md#2-migrations)). A file with `CREATE INDEX CONCURRENTLY` cannot run in a transaction block; convoy's check and the kit's goose handling exist for that.
- **A transaction in a pipeline.** When a statement of a pipelined `BEGIN … COMMIT` fails, the server skips the rest, `COMMIT` included, and "the session remains in an aborted transaction state at the end of the pipeline" ([pipeline mode](https://www.postgresql.org/docs/18/libpq-pipeline-mode.html#LIBPQ-PIPELINE-ERRORS)). Without the explicit `BEGIN`, the pipeline is one implicit transaction, and is rolled back. Run on 2026-12-28 with psql's `\startpipeline`, on 18.7 and 19.0: after a duplicate key in the pipeline, the next query on the connection fails with "current transaction is aborted, commands ignored until end of transaction block" until a `ROLLBACK`. On a pooled connection the next query is another request's.
- pgls `requireIdleInTransactionTimeout` and squawk `transaction-nesting` check the file.

## 12. Query style

sqlfluff runs in PrairieLearn, mimic-code and mergestat ([repos.md](repos.md)). Most of its rules are layout and naming; few catch a wrong result ([tools.md](tools.md#sqlfluff)). sqruff runs the same rules faster; no surveyed repo uses it.

## 13. Batches and plans under load

Read on 2026-12-28. The numbers are what each author measured on their own machine, and none was run again here.

- **Many lookups as one.** A caller that collects the keys waiting at one moment and sends `WHERE path = ANY($1)` answered 49,253 requests a second at 64 clients and 252,161 at 4,096, against 17,849 and 18,289 with one query for each request. One client gained nothing. PostgreSQL 17.6 on a laptop, where a port forward makes each round trip dear ([Mengelkoch, 2026-11-10](https://dev.to/marcomq/batch-your-lookups-14x-the-requestss-from-the-same-postgres-365l)). `= ANY($1)` is one prepared statement for every size, and `IN ($1, …, $n)` is one for each `n`: 37,000 against 27,000 requests a second in the same post.
- **Sorted IDs.** A B-tree scan sorts the array and drops its duplicates itself ([nbtpreprocesskeys.c](https://github.com/postgres/postgres/blob/REL_18_STABLE/src/backend/access/nbtree/nbtpreprocesskeys.c)), and this atlas found no benchmark in which sorting them first made a read faster. For writes the order matters: two batches that lock the same rows in another order deadlock. With `SELECT … ORDER BY id FOR UPDATE` first in both sessions, 0 of 5 runs did, and with it in one session alone, 3 of 3 did ([now-next.nl](https://now-next.nl/en/insights/postgresql-deadlock-detected/)). The docs ask for "a consistent order" too ([deadlocks](https://www.postgresql.org/docs/18/explicit-locking.html#LOCKING-DEADLOCKS)).
- **A generic plan doesn't see the values.** After five runs PostgreSQL may keep one plan for every value ([PREPARE](https://www.postgresql.org/docs/18/sql-prepare.html)). That plan takes an array parameter for 10 items ([selfuncs.c, `estimate_array_length`](https://github.com/postgres/postgres/blob/REL_18_STABLE/src/backend/utils/adt/selfuncs.c)) and `LIMIT $1` for a tenth of the rows ([planner.c, `preprocess_limit`](https://github.com/postgres/postgres/blob/REL_18_STABLE/src/backend/optimizer/plan/planner.c)).
- **The wrong guess can start JIT.** With `LIMIT $1`, always 1, one query was planned for 120 rows. Its forced generic plan passed `jit_above_cost`, and took 96 ms, 95 of them for JIT, against 0.8 ms with `jit = off`. A literal `LIMIT 1` fixed the estimate ([open-postgres-checkpointer #93, 2026-12-14](https://github.com/davidallada/open-postgres-checkpointer/pull/93)). `EXPLAIN (GENERIC_PLAN)` shows that plan.
- **Group commit is there already.** Sessions that commit at the same moment share a flush, also with `commit_delay = 0` ([WAL configuration](https://www.postgresql.org/docs/18/wal-configuration.html)). For 100,000 inserts, 64 at a time took 12.57 s against 133.86 s one after another, and one transaction for up to 64 rows took about 7 s ([Barcia, 2026-12-08](https://dev.to/mbarcia/20x-faster-postgres-writes-what-stateless-hibernate-reactive-actually-unlocked-lck)).
- **Retrying a batch.** One bad row rolls back the whole batch, so the same author answers no caller before the commit, runs a batch with a bad row again row by row, and tries the batch again after a deadlock. When the connection breaks during `COMMIT`, nobody knows whether it went through: only a write that is safe to repeat, such as an ID made beforehand with `ON CONFLICT`, may be sent again.

## Excluded squawk rules

The reasons five configs give for turning off rules that are on by default ([counts](repos.md#squawk-configuration-across-the-five-configs)).

| Rule | Reason given |
| --- | --- |
| `require-lock-timeout`, `require-statement-timeout` | DependencyTrack: "Lock / statement timeouts should be configured once at connection init, outside the migration scripts." formbricks: "Safe statement timeouts depend on the operation and table size; a global value can abort valid migrations." PrairieLearn: "TODO: consider enabling this". |
| `require-concurrent-index-creation`, `-deletion` | PrairieLearn: "These happen in a transaction, so they can't be concurrent." discord/access: indexes are built "non-concurrently so they stay transactional: a cancelled or failed build rolls back cleanly instead of leaving an INVALID index to repair by hand." |
| `prefer-bigint-over-int`, `prefer-timestamp-tz` | discord/access: "every timestamp column is a `NaiveUTCDateTime` (naive, holding UTC)". formbricks: "Prisma Int fields generate INTEGER columns by design"; "Prisma DateTime fields generate TIMESTAMP(3) columns by design". |
| `prefer-identity`, `prefer-text-field` | discord/access: "Schema conventions set by the models, not by any single migration". PrairieLearn and convoy give no per-rule reason. |
| `adding-not-nullable-field`, `adding-foreign-key-constraint`, `constraint-missing-not-valid`, `disallowed-unique-constraint`, and the two timeout rules | discord/access: "Access's tables are small ... so DDL that holds a lock for the length of a scan or index build finishes in well under a second." |
| `ban-drop-column`, `ban-drop-table`, `renaming-*` | PrairieLearn and convoy, with no reason in the file. |

Sources: [DependencyTrack .squawk.toml L19-L26](https://github.com/DependencyTrack/dependency-track/blob/e737604039b7026d0b40043482d7d11f2738e0ac/.squawk.toml#L19-L26), [formbricks .squawk.toml L8-L15](https://github.com/formbricks/formbricks/blob/89a493635a8c741f0867d2e62a30abe9ce8dcfcf/packages/database/.squawk.toml#L8-L15), [PrairieLearn .squawk.toml](https://github.com/PrairieLearn/PrairieLearn/blob/8938f3e9699f14c121ae89c1a40403186da24aac/.squawk.toml#L1-L23), [discord/access .squawk.toml L17-L55](https://github.com/discord/access/blob/c7a4c1b07834f0a7637ba0afaed8b5a7917b29ab/.squawk.toml#L17-L55), [convoy .squawk.toml](https://github.com/frain-dev/convoy/blob/5b3015a92aa87959cdf432dcf2945ffe23e3e1bd/.squawk.toml#L1-L8).
