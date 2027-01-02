# SQL kit

What it is: decided PostgreSQL migration rules, a standalone migration checker, and database invariant SQL templates, each decision backed by a fact.
Why: a migration runs once, on the production database, while old code is still serving. A lock, a rewrite, or a dropped column there is an outage, and no single tool catches all of it.
The one rule: lint every migration with `squawk`, never silence rules inline with `squawk-ignore`, never edit or delete a merged migration, and verify runtime DB invariants directly in database tests.

## Quick start

Copy [scripts/check-migrations.sh](scripts/check-migrations.sh) into your repository (for example `scripts/check-migrations.sh`) and run it in CI and locally:

```sh
sh scripts/check-migrations.sh migrations
```

What `scripts/check-migrations.sh` runs:

- Runs `squawk` v2.77.0 with `--config /dev/null` and this kit's decided rules from [squawk.yaml](squawk.yaml) (`--assume-in-transaction` unless a goose file declares `-- +goose NO TRANSACTION`). A Drizzle migration (`<dir>/<timestamp>_<name>/migration.sql`) runs in a transaction, so `squawk`'s `require-concurrent-*` rules are off for it, unless [its first line takes it out](#a-drizzle-migration-outside-a-transaction). So are they for a flat file of Drizzle 0.x, in a folder with a `meta/_journal.json`, unless the file has a goose annotation. Set `PG_VERSION=19.0` once every database runs PostgreSQL 19 (default `18.0`), and `SQUAWK_REPORTER=gcc` for one line per finding.
- Runs the kit's own migration checks below on `squawk`'s parse of each file (`squawk --debug parse`), so a string or a comment never reads as a statement.
- Reads the statements in a `DO` block like any other, and passes `ENABLE ROW LEVEL SECURITY`, `REVOKE` and `ENABLE ALWAYS TRIGGER` on an object the same file creates, which no client uses yet.
- Reads a [`VALIDATE CONSTRAINT`](RULES.md#validate-under-lock) in the transaction it runs in: the file's own with goose, and everything that `BASE_REF` doesn't have yet with Drizzle.
- Verifies migration immutability against `origin/main` (or `origin/$GITHUB_BASE_REF` in GitHub Actions, configurable via `BASE_REF`): fails if a merged migration was modified or deleted, or if a new migration sorts before the latest merged one in its folder.

| Option | Variable | Does |
| --- | --- | --- |
| `--exceptions <file>` | `MIGRATION_EXCEPTIONS_FILE` | passes the findings that somebody [reviewed](#reviewed-exceptions) |
| `--baseline-fold` | `ALLOW_BASELINE_FOLD=1` | passes the one pull request that [folds the merged migrations into a baseline](#folding-migrations-into-a-baseline) |
| `--history-only` | `HISTORY_ONLY=1` | runs the immutability and order checks alone, without `squawk`, for [migrations of another database](#migrations-of-another-database) |
| `--sqlite` | `SQLITE_MIGRATIONS=1` | for [SQLite and D1](#sqlite-and-d1): runs those two, and fails a new migration that throws data away, also without `squawk` |

To run `squawk` directly on a single file:

```sh
squawk --config /dev/null --pg-version 18.0 --assume-in-transaction \
  --include ban-add-composite-attribute,ban-alter-database-options,ban-alter-extension,ban-alter-function-options,ban-alter-policy-condition,ban-alter-policy-roles,ban-alter-role-options,ban-alter-row-level-security,ban-alter-sequence-values,ban-alter-system-options,ban-alter-view-options,ban-detach-inheritance,ban-disable-trigger,ban-drop-index,ban-drop-policy,ban-drop-trigger,ban-replica-identity,ban-revoke \
  --exclude ban-concurrent-index-creation-in-transaction,dropping-foreign-key-constraint,prefer-robust-stmts,prefer-text-field,require-enum-value-ordering \
  migrations/001_init.sql
```

### Applying migrations

- **Go services (goose):** validate migrations offline with `goose -env none -dir migrations validate` and apply them in Go using `goose.NewProvider(goose.DialectPostgres, db, fsys, goose.WithSessionLocker(locker))` with `lock.NewPostgresSessionLocker` so two deploys cannot race.
- **TypeScript services (Drizzle):** generate SQL migrations with `drizzle-kit generate`, lint them with `scripts/check-migrations.sh drizzle`, and apply them with Drizzle's migrator (`migrate()` from `drizzle-orm/<driver>/migrator`, or `drizzle-kit migrate`) in one migrate job per deploy, never at replica startup. Never `drizzle-kit push`. A file that runs in no transaction needs [a runner of its own](#a-migrate-job-for-marked-files).

### Reviewed exceptions

Some findings are right and the statement is still wanted. List it in a file, and pass that file with `--exceptions`:

```text
# Nobody reads drafts yet: checked on 2026-03-02.
migrations/00012_drafts.sql | truncate | TRUNCATE drafts
drizzle/20260302090000_notes/migration.sql | ban-drop-column | ALTER TABLE orders DROP COLUMN note
```

- An entry is `<migration> | <rule> | <statement>`: the path and the rule as the script prints them, and the whole statement. Spaces, line breaks and the last `;` don't count. For a statement in a `DO` block write that statement, and for `unread-sql` the `EXECUTE` with its string, or the whole `DO` when the block itself is what the checks cannot read.
- It excuses one rule, one of this kit's or one of `squawk`'s, on that statement alone. No entry turns a rule off.
- **An entry that excuses nothing fails.** When the statement changes, somebody reads it again.
- With `--sqlite`, an entry for a merged migration may stay: it did its work.
- A finding on a whole file (`squawk-ignore`, `no-down`, `migration-version`, the history checks) takes no exception.

### A Drizzle migration outside a transaction

`CREATE INDEX CONCURRENTLY` needs a file that runs in no transaction. Mark it on its **first line**, with `-- coding-kit: no-transaction` (or `-- squawk: no-transaction`):

```sql
-- coding-kit: no-transaction
SET lock_timeout = '15s';
--> statement-breakpoint
SET statement_timeout = 0;
--> statement-breakpoint
CREATE INDEX CONCURRENTLY orders_account_idx ON orders (account_id);
```

**Keep a `--> statement-breakpoint` between two statements.** Drizzle's `readMigrationFiles()` (`drizzle-orm/migrator`) splits a file there and nowhere else. PostgreSQL runs statements sent in one query as one transaction, and refuses `CONCURRENTLY` in it.

The script then holds the file to what a goose `NO TRANSACTION` file may hold: `SET` and one statement that a transaction refuses.

**Drizzle's own migrator ignores the mark**, and fails on this file. Use it only when your migrate job reads it: the job runs the file's statements one at a time on one connection, outside a transaction, and then adds the file to Drizzle's history table. [The next section](#a-migrate-job-for-marked-files) has a runner for it. Without such a job, build the index with a lock, or outside the migrations.

**Why `15s` and not `0`:** the build waits for each older transaction, so `lock_timeout` belongs just above the longest one your application may have. With `0`, one forgotten transaction holds the deploy forever.

⚠️ **Long limits have another risk on PlanetScale.** Its `pg_strict` [refused a `VALIDATE CONSTRAINT`](../../atlases/sql/postgres-18-19.md#pg_strict-on-planetscale) when `lock_timeout` and `statement_timeout` were both `10min`, and let other DDL through at `2s` and `15s`. Which of the two it objects to is unknown. The pairs that the runner below sets, `10min` with `2s` and `10min` with `15s`, have not been tried there, and neither has the file above. Run each migration on a staging database on PlanetScale first.

### A migrate job for marked files

Copy [pg-migration-runner.ts](templates/pg-migration-runner.ts) and [its test](templates/pg-migration-runner.test.ts). It has no dependencies. Give it one direct connection, the file's statements as `readMigrationFiles()` splits them, and a function that adds the file to Drizzle's history. It sets these limits before the file, so **a `SET` in the file wins**, and resets every setting after it:

| The file's statement | `statement_timeout` | `lock_timeout` | Why |
| --- | --- | --- | --- |
| `VALIDATE CONSTRAINT` | longer than your longest scan (`10min`) | the connection's own (`2s`) | It takes [`SHARE UPDATE EXCLUSIVE`](https://www.postgresql.org/docs/18/sql-altertable.html) on the table, and for a foreign key `ROW SHARE` on the one it refers to. Neither blocks reads or writes. Only the scan after them is long. |
| `CREATE` or `DROP INDEX CONCURRENTLY` | longer than your longest build (`10min`) | just above the `transaction_timeout` of the application's role (`15s` for `10s`) | It waits for each older transaction, and [the limit applies to each wait](https://www.postgresql.org/docs/18/runtime-config-client.html#GUC-LOCK-TIMEOUT). |
| any other | the connection's own | the connection's own | Most DDL blocks the table, so it must not run for long. |

- **Set the connection's own limits when it opens,** with `-c lock_timeout=2s` in its options or with `ALTER ROLE`. `RESET ALL` goes back to those. It drops what you `SET` after connecting, such as a limit or a `search_path`, and keeps a `SET ROLE`.
- **A `RESET` that fails hides nothing.** The error lists the statement's failure first, and then that of the `RESET`. Close that connection, and don't give it back to a pool: its limits may still be raised.
- **`VALIDATE CONSTRAINT` in a marked file needs a [reviewed exception](#reviewed-exceptions)** from `no-transaction`, because it can run in a transaction. Take it out of one when its `ADD CONSTRAINT ... NOT VALID` may be pending too: Drizzle runs both in one transaction, which keeps the first one's lock on the table during the scan.

**Try again only after a real wait for a lock,** and only what leaves nothing half done. `shouldRetry` says yes to SQLSTATE `55P03` in a file with nothing but `SET`, `VALIDATE CONSTRAINT` and `DROP INDEX CONCURRENTLY`. It says no when:

- `routine` starts with `pg_strict::`. The extension refuses the same statement again under the same limits.
- The file holds anything else. A `CREATE INDEX CONCURRENTLY` can leave an `INVALID` index, which you drop by hand first: a repeat fails with `already exists`, and one with `IF NOT EXISTS` reports success with the broken index still there. `REINDEX ... CONCURRENTLY` and `DETACH PARTITION ... CONCURRENTLY` can stop halfway too.
- The statement ran, and a later step failed.

**The log shows no row's value.** The `message`, `detail`, `hint` and `where` of an error can hold one, and so can the parameters that Drizzle's own error prints. So `extractSafePgErrorMeta` finds the driver's error under those that wrap it, and keeps these alone. In PostgreSQL's own errors they hold no value. A function can put one there, with `RAISE ... USING CONSTRAINT = value`:

| Field | Tells |
| --- | --- |
| `name` | the kind of error, such as `TypeError`, which has no `code` |
| `code` | the SQLSTATE |
| `routine`, `file`, `line` | who raised it. `55P03` from `ProcessInterrupts` is a lock that took too long, and from `pg_strict::checks::ddl::timeout::check` a refusal |
| `schema`, `table`, `constraint` | the object |
| `phase` | the step of the runner: `set-limits`, `statement`, `reset-limits` or `record`. When one of the last two is the first failure, the statement ran and the history doesn't have it |

### Folding migrations into a baseline

A new service can end up with a hundred migrations that nobody needs to read again. To replace them with one, in one pull request:

1. Delete every merged migration of the folder, and add the baseline, with a version after the newest one that was merged.
2. Run the script with `--baseline-fold` in that pull request alone. It passes only when nothing merged is left in the folder, `BASE_REF` has nothing this branch lacks, and the baseline sorts after all it replaces.
3. On each database that ran the old migrations, record the baseline as applied instead of running it.

Three things break in silence:

- ⚠️ **The baseline builds another database.** Build one database from the old migrations and one from the baseline, and compare their catalogs before you merge: `pg_dump --schema-only` of each, with functions, triggers, policies, grants and settings. A generated baseline lacks all that somebody wrote by hand.
- ⚠️ **A test that searches a whole file now proves nothing.** "This file has `SET search_path`" was true of one function, and in a baseline any other function makes it true. Ask the parsed statement or the database, as `definer-search-path` and [roles.sql](templates/roles.sql) do.
- ⚠️ **A test that names a file reads an old version.** One that reads a function's body from its first migration misses each later `CREATE OR REPLACE`. Read the function from the database, with `pg_get_functiondef`.

### Migrations of another database

`squawk` parses PostgreSQL alone (decision 9). A merged migration of another database must not change either, so run the history checks on their folder, with no `squawk` installed:

```sh
sh scripts/check-migrations.sh --history-only mysql/migrations
```

### SQLite and D1

`--sqlite` runs the same history checks, and reads each migration that `BASE_REF` doesn't have yet:

```sh
sh scripts/check-migrations.sh --sqlite d1/migrations
```

| Check | Fails on |
| --- | --- |
| [`sqlite-drop-table`](RULES.md#sqlite-drop-table) | a `DROP TABLE`, other than of a table that the same migration made, and a rebuild that relies on `PRAGMA defer_foreign_keys = ON` |
| [`sqlite-drop-column`](RULES.md#sqlite-drop-column) | `ALTER TABLE ... DROP COLUMN`, also without the word `COLUMN` |
| [`all-rows`](RULES.md#all-rows) | a `DELETE` or an `UPDATE` with no `WHERE` of its own. Write `WHERE true` when every row is meant |

- **A table rebuild passes,** the one that SQLite's docs give and that `drizzle-kit` writes, in one migration and in this order: `CREATE TABLE new`, `INSERT INTO new SELECT ... FROM old`, `DROP TABLE old`, `ALTER TABLE new RENAME TO old`. It doesn't compare the columns, or read a `WHERE` in the copy, so a rebuild that leaves something behind passes too.
- ⚠️ **A rebuild can empty the tables that refer to the old one.** With foreign keys on, `DROP TABLE` first deletes every row, and `ON DELETE CASCADE` [deletes theirs too](https://sqlite.org/foreignkeys.html#fk_schemacommands). `PRAGMA foreign_keys=OFF` does [nothing inside a transaction](https://sqlite.org/pragma.html#pragma_foreign_keys), so on SQLite run it before the `BEGIN`, check that `PRAGMA foreign_keys` then returns `0`, and turn it on again in a `finally`. The check can't see how your migrator runs the file.
- ⚠️ **`PRAGMA defer_foreign_keys = ON` doesn't prevent that.** It [delays the check](https://sqlite.org/pragma.html#pragma_defer_foreign_keys) of a foreign key, not its `ON DELETE CASCADE` or `ON DELETE SET NULL` action. Cascading child rows are gone (or their foreign keys set to `NULL`), and `PRAGMA foreign_key_check` returns no rows, because nothing is left that refers to a missing parent. A rebuild that relies on it fails `sqlite-drop-table`.
- **On D1, foreign keys [stay on](https://developers.cloudflare.com/d1/sql-api/foreign-keys/),** and `PRAGMA foreign_keys=OFF` does nothing, though the check passes it. This includes a rebuild with both pragmas, as Prisma writes it. Prefer `ALTER TABLE ... ADD COLUMN`. When a rebuild is the only way, [rebuild the tables that refer to it, and those that refer to them, dropping the outermost first](RULES.md#sqlite-drop-table), and fail the migration when a table's row count or non-null reference count changes.
- ⚠️ **D1's `batch()` rolls back on an error alone.** It runs [in one transaction](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch), and an `UPDATE ... WHERE credits > 0` that matches no row is no error: the statements after it still run and commit. Let the database refuse instead, with a `CHECK` constraint or a `BEFORE INSERT` trigger that calls `RAISE(ABORT, ...)`.
- **What isn't run by the migration passes:** a `-- +goose Down` section, the body of a trigger, and what a string, a comment or a quoted name says.
- **When you mean it,** list the statement as a [reviewed exception](#reviewed-exceptions).
- With `SKIP_HISTORY_CHECK=1` it can't tell which migrations are merged, and reads them all.

## Decisions

| # | Decision | Why |
| --- | --- | --- |
| 1 | **One migration history per database.** Go services apply migrations with `goose`; TypeScript services with Drizzle's migrator, on the SQL `drizzle-kit generate` writes. Never mix in another runner (`dbmate`, Atlas, `graphile-migrate`) or run `drizzle-kit push`. | Each runner tracks its own history table, and `drizzle-kit push` changes the database with no migration at all. |
| 2 | **Timeouts live in each migration.** `squawk`'s `require-lock-timeout` and `require-statement-timeout` stay on. | A migration that waits for a lock queues every query behind it; the file that takes the lock is where its limit is read and reviewed. |
| 3 | **No down migrations.** A `-- +goose Down` section fails `no-down`. | A Down section is code no test runs, and running one on a database with data loses what was written since the Up section ran. |
| 4 | **`timestamptz` and `bigint`**, in SQL (`squawk`'s `prefer-timestamp-tz`, `prefer-bigint-over-int`, `prefer-bigint-over-smallint`) and in Drizzle schemas (the TypeScript kit's `coding-kit/drizzle-column-types`). | A timestamp without a zone stores a wall-clock time from no known zone, and a 32-bit key runs out; catching it in the schema avoids rewriting generated SQL. |
| 5 | **`squawk` is the only migration linter.** Every one of its 79 rules is decided in [squawk.yaml](squawk.yaml). | One owner per finding. |
| 6 | **Database tests are templates** (UTC, role posture, indexes, query plans and their cost, Drizzle schema drift), each of which plants its violations first and fails unless it catches them. | 0 of 28 surveyed repos assert their runtime role or session time zone ([atlas](../../atlases/sql/README.md)). |
| 7 | **Migration lint stays offline.** The DB invariant templates run in the project's own database tests. | A static lint check that needs a live database gives a different answer on each machine. |
| 8 | **No query linter.** `sqlc` checks Go queries (`sqlc vet` with the kit's [sqlc.yaml](templates/sqlc.yaml)), and Drizzle builds TypeScript queries from the schema. | Both read the schema the migrations make, which a text linter does not. |
| 9 | **PostgreSQL only,** but for `--sqlite`, which looks for lost data and nothing else. `--history-only` lints nothing. | Every rule above is PostgreSQL's. A dropped table is gone in SQLite too, and `squawk` can't parse its SQL. |
| 10 | **One migrator at a time.** Go services apply migrations with goose's `Provider` and a session lock (the Go analyzers' `gooselock`). TypeScript services run Drizzle's migrator once per deploy, in a single migrate job, never at the start of each replica. | `goose`'s package functions take no lock; `goose.WithSessionLocker` ([provider_options.go:74](https://github.com/pressly/goose/blob/v3.30.2/provider_options.go#L74)) with `lock.NewPostgresSessionLocker` ([lock/postgres.go:71](https://github.com/pressly/goose/blob/v3.30.2/lock/postgres.go#L71)) does. Drizzle's migrator takes no lock (`drizzle-orm/up-migrations/pg-program.js` at 1.0.0-rc.6). |
| 11 | **PostgreSQL 18 is the floor, 19 is opt-in.** Target PostgreSQL 18 by default (`PG_VERSION=18.0`), and switch to `19.0` once every database runs 19. | Only one managed service ran 19 in production on 2026-12-15, and 19's `REPACK` is a syntax error on 18 ([postgres-18-19.md](../../atlases/sql/postgres-18-19.md#managed-services)). |
| 12 | **Files `sqlc` reads use PostgreSQL 18 syntax, and not 19's.** `sqlc`'s own syntax error enforces it, also when `PG_VERSION` is `19.0`. | `sqlc` v1.32.0 parses with PostgreSQL 18's parser ([oliphant](https://github.com/sqlc-dev/oliphant/tree/v0.2.1)). It reads `RETURNING OLD/NEW`, `VIRTUAL`, `WITHOUT OVERLAPS` and `NOT NULL ... NOT VALID`, and refuses 19's `ON CONFLICT DO SELECT` and `REPACK`. `TestSqlcSyntax` runs each. |

## Decided rules

`squawk` v2.77.0 has 79 rules, all decided in [squawk.yaml](squawk.yaml): 65 on (47 of 52 default-on, 18 of 27 opt-in) and 14 off.

The kit's own checks are in [checks.yaml](checks.yaml), and [RULES.md](RULES.md) shows bad and good SQL for each. `scripts/check-migrations.sh` runs them, and the fixture tests run the script itself on [testdata/fixtures](testdata/fixtures):

| Check | Fails on |
| --- | --- |
| [`squawk-ignore`](RULES.md#squawk-ignore) | an inline `squawk-ignore` comment |
| [`no-down`](RULES.md#no-down) | a `-- +goose Down` section, in any case, as goose reads it |
| [`transaction`](RULES.md#transaction) | a statement PostgreSQL refuses in a transaction block (`CONCURRENTLY`, `VACUUM`, `ALTER SYSTEM`, ...) in a goose file that runs in one |
| [`drizzle-transaction`](RULES.md#drizzle-transaction) | the same statements in a Drizzle migration, which runs in one transaction unless its first line says otherwise |
| [`no-transaction`](RULES.md#no-transaction) | a `NO TRANSACTION` file, or a Drizzle file marked `no-transaction`, with anything other than `SET` and one non-transactional statement |
| [`migration-version`](RULES.md#migration-version) | two files in a folder with the same goose version |
| [`table-rewrite`](RULES.md#table-rewrite) | `VACUUM FULL` or `CLUSTER` on PostgreSQL 18 (`squawk`'s `prefer-repack` reports them from 19) |
| [`postgres-19`](RULES.md#postgres-19) | `REPACK` when targeting PostgreSQL 18 |
| [`set-expression`](RULES.md#set-expression) | `ALTER COLUMN ... SET EXPRESSION` |
| [`view-security-invoker`](RULES.md#view-security-invoker) | a `CREATE VIEW` without `WITH (security_invoker = true)`, or an `ALTER` that turns it off, which checks the view owner's permissions and row-level security instead of the caller's |
| [`all-rows`](RULES.md#all-rows) | a `DELETE` or an `UPDATE` with no `WHERE` of its own, also inside a `WITH` or a `DO` block. Write `WHERE true` when every row is meant |
| [`definer-search-path`](RULES.md#definer-search-path) | a `SECURITY DEFINER` function or procedure with no `SET search_path` of its own (`SET app.search_path` is another setting). Each function is read alone, so one that has it hides no other |
| [`grant-to-public`](RULES.md#grant-to-public) | a `GRANT ... TO PUBLIC`, also in `ALTER DEFAULT PRIVILEGES` |
| [`truncate`](RULES.md#truncate) | `TRUNCATE` with no `CASCADE` (`squawk`'s `ban-truncate-cascade` reports the rest), but for a temporary table that the same file makes |
| [`role-bypasses-rls`](RULES.md#role-bypasses-rls) | `CREATE ROLE` (or `USER`, `GROUP`) with `SUPERUSER` or `BYPASSRLS` (`squawk`'s `ban-alter-role-options` reports `ALTER ROLE`) |
| [`open-rls-policy`](RULES.md#open-rls-policy) | a `CREATE POLICY` with `USING (true)` or `WITH CHECK (true)` for every role: no `TO`, or `TO PUBLIC`. `FOR SELECT` and `AS RESTRICTIVE` pass |
| [`locks-whole-table`](RULES.md#locks-whole-table) | `LOCK TABLE` with no mode or in one that stops writes (`SHARE`, `SHARE ROW EXCLUSIVE`, `EXCLUSIVE`, `ACCESS EXCLUSIVE`), `ALTER TABLE ... SET LOGGED` or `SET UNLOGGED`, `ALTER TABLE` or `ALTER INDEX ... SET TABLESPACE`, and on a table that no new migration creates, `SET ACCESS METHOD`, `ADD COLUMN` with a `CHECK`, and an `EXCLUDE` constraint |
| [`validate-under-lock`](RULES.md#validate-under-lock) | `VALIDATE CONSTRAINT` after a statement that locks a table in the same transaction. With Drizzle, all that `BASE_REF` doesn't have yet is one transaction |
| [`unread-sql`](RULES.md#unread-sql) | what the checks cannot read: `EXECUTE` in a `DO` block, a `DO` block in another language or in a `U&''` string, or in quotes with an `E''` string inside (write the body in `$$`), `CREATE RULE`, `CREATE MATERIALIZED VIEW` |

The linters a project already runs hold the rest of the decisions, in its code:

| Check | Runs in | Fails on |
| --- | --- | --- |
| `coding-kit/drizzle-column-types` | Oxlint (TypeScript kit) | `timestamp()` without `withTimezone: true`; `integer()`, `smallint()`, `serial()`, `smallserial()` |
| `migrations` pick | Oxlint's `no-restricted-imports` (TypeScript kit) | an import of `dbmate` or `graphile-migrate` |
| `migrations` pick | `depguard` (Go kit) | an import of `golang-migrate`, Atlas, `sql-migrate` or `dbmate` |
| `gooselock` | Go analyzers (Go kit) | goose's package-level `Up`, `Down`, `Run`, ... or `NewProvider` without `WithSessionLocker` or `WithLocker`, outside tests |

No tool checks for `drizzle-kit push` in scripts and CI; decision 1 rules it out. The repo kit's [agent settings](../repo/claude/settings.json) ask you before an agent runs it.

## Calls a project may notice

- **A Drizzle migration builds an index with a lock.** Drizzle's migrator runs every migration in one transaction, where `CONCURRENTLY` fails, so `require-concurrent-index-creation`, `-index-deletion`, `-partition-detach` and `-reindex` are off for Drizzle files. An index build on a large table blocks writes until it ends.
- **Two Drizzle migrations can be safe alone and not together.** What one deploy brings runs in one transaction. Ship `NOT VALID` in one deploy and its `VALIDATE CONSTRAINT` in the next. goose needs two files and no second deploy.
- **A materialized view fails.** It has no row-level security, and shows rows as its owner reads them. When each of its readers may see every row, list it as a [reviewed exception](#reviewed-exceptions).
- **No timeout may cut off a concurrent build.** It blocks no reads or writes, and a timeout that interrupts it leaves an `INVALID` index behind. For a `CONCURRENTLY` statement in a `NO TRANSACTION` file, set `statement_timeout` to `0`, or to more than the build can take. Set `lock_timeout` just above your application's `transaction_timeout`, or to `0` when its transactions have no limit.
- **`prefer-robust-stmts` is off.** Its fix, `IF NOT EXISTS`, keeps the `INVALID` index a failed concurrent build left, so a retry reports success with no usable index.
- **`prefer-text-field` is off.** Its fix drops the length limit, and 3 of 5 surveyed configs turn it off.
- **`require-enum-value-ordering` is off.** `drizzle-kit` appends enum values without `AFTER`.
- **`ban-alter-generated-expression` is off.** It also reports every generated column added to a table, which breaks no insert that names its columns; `set-expression` keeps its other half.
- **`adding-not-nullable-field` and `constraint-missing-not-valid` stay on for 18 and 19.** Their fixes (a `CHECK` constraint; `NOT VALID` then `VALIDATE CONSTRAINT`) are safe on both.

## PostgreSQL 18 and 19

| Write | Not | Where |
| --- | --- | --- |
| `id uuid PRIMARY KEY DEFAULT uuidv7()` on a new table | `gen_random_uuid()` for a key the index sorts by | 18 |
| `ADD CONSTRAINT c NOT NULL col NOT VALID`, then `VALIDATE CONSTRAINT c` in the next migration, or with Drizzle in [the next deploy](RULES.md#validate-under-lock) | `SET NOT NULL` on a large table | 18 |
| `GENERATED ALWAYS AS (expr) VIRTUAL`, the keyword written out | a bare `GENERATED ALWAYS AS (expr)`, which is virtual on 18 and a syntax error on 17 | 18 |
| `UPDATE ... RETURNING OLD.status AS old_status, NEW.status AS new_status` | a `SELECT` before the `UPDATE`, which another request can get in between | 18 |
| `REPACK (CONCURRENTLY) t` alone in a `NO TRANSACTION` file | `VACUUM FULL`, `CLUSTER` | 19, not where `sqlc` reads |
| `INSERT ... ON CONFLICT DO SELECT ... RETURNING` | `ON CONFLICT DO UPDATE SET x = x` | 19, not where `sqlc` reads |

Name both columns of a `RETURNING OLD.x, NEW.x` in a `sqlc` query, or the Go fields are `X` and `X_2`. In an `INSERT`, `sqlc` makes the `OLD` ones nullable: a new row has none before it.

Drizzle 1.0.0-rc.6 has no helper for three of them:

| Feature | Write |
| --- | --- |
| `uuidv7()` | `uuid("id").primaryKey().default(sql\`uuidv7()\`)` |
| A virtual column | `.generatedAlwaysAs(sql\`price * 100\`)` in the schema, then change `STORED` to `VIRTUAL` in the generated `migration.sql` |
| `RETURNING old/new` | ``db.execute(sql`UPDATE orders SET status = ${status} WHERE id = ${id} RETURNING old.status, new.status`)`` |

## PostgreSQL races that no check sees

- **Lock first, and check in the next statement.** Under `READ COMMITTED`, a statement sees [what was committed before it began](https://www.postgresql.org/docs/18/transaction-iso.html#XACT-READ-COMMITTED). One that takes a row lock or `pg_advisory_xact_lock(...)` and checks another table too reads that table as it was before the wait. Take the lock, then check in a statement of its own. Every writer must take the same lock, and under `REPEATABLE READ` the second statement reads the old snapshot too.
- **Backfill with `IS DISTINCT FROM`, not `IS NULL`.** To replace a column while old code runs: add the new column, write both, wait until no old writer is left, run `UPDATE ... WHERE new_col IS DISTINCT FROM old_col`, move the readers, stop writing the old column, and drop it a release later. `IS NULL` misses a row that new code filled and old code then changed.

## Query rules (`sqlc vet`)

[templates/sqlc.yaml](templates/sqlc.yaml) is a `sqlc` configuration for Go on pgx v5 to copy to the repository root. `sqlc vet` runs its rules offline, with no database:

| Rule | Fails on |
| --- | --- |
| [`write-needs-where`](RULES.md#write-needs-where) | a query that runs `UPDATE` or `DELETE`, first or in or after a `WITH`, and has no `WHERE` outside its strings and comments, or a `WITH` that the rule cannot read, such as one with comments nested more than eight deep. Write `WHERE true` when every row is meant. A `WHERE` inside a subquery or a CTE hides a missing one. The TypeScript kit's `drizzle-write-needs-where` holds the same rule for Drizzle. |

`go test -run TestSqlcVetTemplate ./kits/sql/` runs the pinned `sqlc` on [testdata/sqlc](testdata/sqlc) and checks which queries it reports.

## Database invariant templates

[templates/](templates) holds files to copy into your project's database tests. Run each SQL file with `psql -v ON_ERROR_STOP=1 -f` after applying migrations. Each plants its violations inside a rolled-back block and fails unless it catches them, then checks the live database. A failure raises SQLSTATE `KIT01`. One file is no test: [pg-migration-runner.ts](templates/pg-migration-runner.ts) [runs migrations](#a-migrate-job-for-marked-files).

| Template | Run as | Fails when |
| --- | --- | --- |
| [utc.sql](templates/utc.sql) | the application's role, also one with no `TEMPORARY` | the session time zone is not UTC, or a column is `timestamp without time zone` (the `tstamp` of goose's own table passes) |
| [roles.sql](templates/roles.sql) | a superuser in CI, and any role with `TEMPORARY` on a live database, with `PGOPTIONS='-c kit.runtime_role=<role>'` | the role can do more than read and write rows, or the database gives a way around its privileges ([below](#what-rolessql-checks)) |
| [query-plans.sql](templates/query-plans.sql) | **the application's role**, directly or with `SET ROLE` | a listed query's generic plan, with sequential scans off, does not use the index named for it |
| [query-plans-cost.sql](templates/query-plans-cost.sql) | an administrator, with `PGOPTIONS='-c kit.runtime_role=<role>'`; the queries run as that role | a listed query reads too many rows or pages for a tenant of 50,000 rows, returns far more rows than the planner expected, or is compiled with JIT |
| [indexes.sql](templates/indexes.sql) | a role that may make a schema and temporary objects | a table has the same index twice, a unique index holds the whole primary key, or a foreign key with `ON DELETE CASCADE`, `SET NULL` or `SET DEFAULT` has no index ([below](#what-indexessql-reports)) |
| [drizzle-schema-drift.test.ts](templates/drizzle-schema-drift.test.ts) | a role that may make databases, on a test server | the database that the migrations build is not the one that the Drizzle schema describes |

`KIT_POSTGRES=1 go test -run 'TestTemplates|TestIndexesTemplate' ./kits/sql/` tests the five SQL files against PostgreSQL 18.7 and 19.0 in Docker (images pinned by digest).

### What roles.sql checks

- **The role's attributes and memberships:** it is `SUPERUSER`, `BYPASSRLS`, `CREATEROLE`, `CREATEDB`, or `REPLICATION`, or a member of a role that is; or it reads or writes every table or the server's files.
- **What the role owns:** any object, such as a table, function, type or schema, itself or through a role it is a member of. Large objects are data, and pass.
- **What the role was granted:** `TRUNCATE`, `REFERENCES`, `TRIGGER` or `MAINTAIN` on a table, which `GRANT ALL` gives, or `CREATE` on a schema or the database, itself or through a role that it can `SET ROLE` to, or can grant itself that (`ADMIN OPTION`).
- **The role's settings:** an MD5 password, or no `TimeZone`, `statement_timeout`, or `idle_in_transaction_session_timeout` of its own (`0` in any unit is none, and what `ALTER ROLE … IN DATABASE` sets for this database wins).
- **The database, outside extensions:** a `SECURITY DEFINER` function with no fixed `search_path`, or that `PUBLIC` may call; a view without `security_invoker`, a materialized view, or a rule; a constraint left `NOT VALID`.
- **Row-level security, when you ask:** with `-c kit.rls_schemas=shop,billing`, a table in those schemas without both `ENABLE` and `FORCE ROW LEVEL SECURITY`, or a permissive policy there with `USING (true)` or `WITH CHECK (true)`, for more than `SELECT`, that applies to `PUBLIC`, the role, or a role it is a member of. Keep the migrations' own table in another schema.

It reads `pg_roles`, so the role that migrates can run it on a live database. Such a role may not plant every violation, or read passwords: a `WARNING` names what was not planted, and a `NOTICE` says that MD5 was not checked. Run it as a superuser in CI, where nothing is left out.

### Which query test to use

- **Every query on a large table goes in `query-plans.sql`.** It is fast, and needs no rows. Run it as the application's role: an administrator skips row-level security, so the plan it sees is not the one your users get. Set what the policies read first (`SET app.account_id = 1`).
- **The few that run most, or serve your largest tenants, go in `query-plans-cost.sql` too.** With an index that fits, a query can still read 50,000 rows to return 20. It makes many small tenants and a large one, and measures what `EXPLAIN (ANALYZE, BUFFERS)` counted.
- **Check each of those in stale statistics.** Right after `ANALYZE` the planner knows about the large tenant. In production it may still think that every tenant has one row, and choose a loop that reads the table once per row. `kit_stale_statistics` puts it in that state.
- **A query that PostgreSQL compiles with JIT fails.** Compiling can take longer than a short query runs, and the planner decides by its cost estimate, which can be far off. PostgreSQL 18 has `jit` on by default, and 19 has it off. Pass `allow_jit => true` for a report that reads a lot.
- **`EXPLAIN` doesn't look inside a PL/pgSQL function.** The plan of `SELECT latest_orders(1)` is one `Result` with no `JIT` in it, also when every query in the function is compiled. Give `kit_check_cost` the query from its body, and on 18 turn JIT off for a function that runs often: `ALTER FUNCTION latest_orders(bigint) SET jit = off`. Leave a `LANGUAGE sql` function without it: one with a `SET` is no longer inlined ([wiki](https://wiki.postgresql.org/wiki/Inlining_of_SQL_functions)).

### What indexes.sql reports

- **The same index twice:** one table, access method and `WHERE`, and the same columns or expressions in the same order, with the same operator classes, collations and directions. Storage options such as `fillfactor`, `fastupdate` and `pages_per_range` make no difference: they change an index's size and speed, and not the rows it finds. Every write pays for both. One of them may do more, by being unique for example: keep that one.
- **A unique index with the whole primary key in it,** such as `UNIQUE (status, id)` beside `PRIMARY KEY (id)`. Its uniqueness is redundant with the primary key: no two rows have the same `id` anyway. One that a foreign key or the replica identity uses passes.
- **A foreign key with no index to find its rows,** when it says `ON DELETE CASCADE`, `SET NULL` or `SET DEFAULT`. Each `DELETE` of a parent looks for its rows. With 3 million child rows, ten deletes took 545 ms without an index and 0.5 ms with one (PostgreSQL 18.7).

⚠️ **That is no order to drop the index.** It may serve reads, where a plain index does the same, or an `ON CONFLICT (status, id)` may name it. And a foreign key needs none when its table stays small, or when nobody deletes the parent. List each one that you keep, an index by schema and name, and a foreign key by schema, table and name: `PGOPTIONS='-c kit.allowed_indexes=shop.orders_status_id_key,shop.orders.orders_plan_id_fkey'`. A name that excuses nothing fails.

Which index serves `FOREIGN KEY (account_id, order_id) REFERENCES orders (account_id, id)`:

| ✅ Passes | ❌ Does not |
| --- | --- |
| `(account_id, order_id)`, `(order_id, account_id)`, and either with more columns after it | `(created_at, order_id)`, `(account_id, created_at, order_id)`, `(created_at) INCLUDE (order_id)` |
| `(order_id)`, when `orders (id)` is unique | `(account_id)`, which finds every row of the account |
| `WHERE order_id IS NOT NULL` | any other `WHERE`, such as `deleted_at IS NULL`: the delete looks for the other rows too |
| `USING hash (order_id)`, or an `EXCLUDE` that starts with it | a block range index, one of an expression, one with another collation than the column, or one left `INVALID` |

`NO ACTION` and `RESTRICT` pass without one: a project that never deletes the parent can leave the index out on purpose. A partitioned table is reported once, and passes when each partition has an index of its own. `ON UPDATE CASCADE` needs the index too when a parent's key changes, and the check says nothing about it: few projects ever change one.

### Drizzle verification

`drizzle-kit check` and `drizzle-kit generate` compare the schema with Drizzle's own snapshots. Neither reads the SQL, so an edit to a `migration.sql` by hand goes unseen. [drizzle-schema-drift.test.ts](templates/drizzle-schema-drift.test.ts) builds one database from the migrations and one from `drizzle-kit export`, and compares the tables, columns, constraints, indexes, policies, views and enums that PostgreSQL has in each. It runs in Vitest and needs `psql`.

### Row-level security

[templates/rls.sql](templates/rls.sql) proves that one tenant can't reach another one's rows. Run it as a superuser on a test database, once each table with a tenant column has a row of one tenant. Its first lines list the settings. It fails when:

- a table with the tenant's column has row-level security off, or not forced, which lets its owner past it. That goes for each partition too;
- the role reads a view that has no `security_invoker = true`, or a materialized view. The first reads as its owner, and the second has no policies. A view from an extension passes;
- a session that never set the tenant, or left it empty, reads a row;
- a second tenant reads, updates or deletes a row that isn't its own, also where the role may read some of the columns, or a tenant can give its rows to another one;
- it would prove nothing: a table with no row to test with, a schema or a column that isn't there, or a setting that the policies don't read.

It tries the writes with no `WHERE`. With one, PostgreSQL applies the `SELECT` policies too, and these hide an `UPDATE` or `DELETE` policy that is open to everyone. `KIT_POSTGRES=1 go test -run TestRlsTemplate ./kits/sql/` runs it on PostgreSQL 18.7 and 19.0.

## Known limits

- With `--sqlite` it does not parse SQLite's whole grammar: it splits a file into tokens, and looks for these three alone.
- **Merged is not deployed.** `validate-under-lock` takes what `BASE_REF` has as deployed. Two Drizzle migrations that two pull requests merged, and that one deploy then runs, pass. With `SKIP_HISTORY_CHECK=1` it can't tell which migrations are new, and reads each file alone. It reports nothing in a migration that `BASE_REF` has, and `locks-whole-table` reports no `CHECK` or `EXCLUDE` there: both ran already.
- **`DROP TABLE` counts as no lock** for `validate-under-lock`. It also locks each table that its foreign keys point to, and the file doesn't say which.
- **These take a lock too, and `validate-under-lock` doesn't count them:** `REFRESH MATERIALIZED VIEW`, `ALTER MATERIALIZED VIEW`, `ALTER FOREIGN TABLE`, `DROP VIEW`, and `ALTER INDEX ... SET` with `fastupdate`, `buffering` or `autosummarize` (`fillfactor` on a B-tree lets others write). `pg_locks` on PostgreSQL 18.7 shows `ACCESS EXCLUSIVE` for each. Put the `VALIDATE CONSTRAINT` before them.
- **`COMMIT AND CHAIN` counts as the end of the transaction** for `validate-under-lock`. It starts the next one at once, and the locks of that one don't count.
- **A name without a schema is a temporary table's** from the `CREATE TEMP TABLE` on, until a statement of the file drops it, renames it or rolls it back. One that a `DO` block makes doesn't count, because an `IF` can skip it: write `pg_temp.picked` there. A `search_path` that names `pg_temp` last finds the real table first, and the script doesn't read that.
- **`PRIMARY KEY USING INDEX` passes,** and scans the table under an `ACCESS EXCLUSIVE` lock when a column of the index may still be `NULL`, which no file says. Give the columns a validated `NOT NULL` first.
- The script does not read the body of a function. It reports SQL that a `DO` block runs from a string, and a `DO` block that is not plain PL/pgSQL (`unread-sql`), and cannot check what is in them.
- `goose`'s command line runs a `NO TRANSACTION` file's statements on a connection pool (`migration_sql.go` at v3.30.2), so a session `SET` may in theory reach a different connection than the statement after it. `goose.Provider` runs them on one connection.
- `squawk` v2.77.0 knows PostgreSQL 19 (`prefer-repack`) and parses its syntax. What it misses: no rule checks that a statement exists in the declared release (covered for `REPACK` by `postgres-19`), and `adding-not-nullable-field` names the `CHECK` path rather than 18's `NOT NULL ... NOT VALID`.

## Picks

| Job | Pick | Refused |
| --- | --- | --- |
| Apply Go migrations | `goose` v3.30.2 | `golang-migrate`, Atlas, `sql-migrate`, `dbmate` |
| Apply TypeScript migrations | Drizzle's migrator (drizzle-orm 1.0.0-rc.6) | `dbmate`, `graphile-migrate`, `drizzle-kit push` |
| Generate TypeScript migrations | `drizzle-kit` 1.0.0-rc.6 | unreviewed schema pushes |
| Lint migrations | `squawk` v2.77.0 | a second migration linter |
| Check Go queries | `sqlc` v1.32.0 | a SQL text linter |

The facts behind each are in [atlases/sql/](../../atlases/sql/README.md).

## Upgrades

`sh kits/sql/rules.sh` writes the rules `squawk` has at the pinned release into [testdata/rules/squawk.txt](testdata/rules/squawk.txt). `go test ./kits/sql/...` fails when a rule has no decision, a decision names one that is gone, or a default differs from `squawk`'s. [testdata/fixtures](testdata/fixtures) holds a migration that breaks each rule that is on, and clean migrations that must pass; the tests run the pinned `squawk` on them.
