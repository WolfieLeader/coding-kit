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

- Runs `squawk` v2.77.0 with `--config /dev/null` and this kit's decided rules from [squawk.yaml](squawk.yaml) (`--assume-in-transaction` unless a goose file declares `-- +goose NO TRANSACTION`). A Drizzle migration (`<dir>/<timestamp>_<name>/migration.sql`) always runs in a transaction, so `squawk`'s `require-concurrent-*` rules are off for it. Set `PG_VERSION=19.0` once every database runs PostgreSQL 19 (default `18.0`), and `SQUAWK_REPORTER=gcc` for one line per finding.
- Runs the kit's own migration checks below on `squawk`'s parse of each file (`squawk --debug parse`), so a string or a comment never reads as a statement.
- Reads the statements in a `DO` block like any other, and passes `ENABLE ROW LEVEL SECURITY` and `REVOKE` on an object the same file creates, which no client uses yet.
- Verifies migration immutability against `origin/main` (or `origin/$GITHUB_BASE_REF` in GitHub Actions, configurable via `BASE_REF`): fails if a merged migration was modified or deleted, or if a new migration sorts before the latest merged one in its folder.

To run `squawk` directly on a single file:

```sh
squawk --config /dev/null --pg-version 18.0 --assume-in-transaction \
  --include ban-add-composite-attribute,ban-alter-database-options,ban-alter-extension,ban-alter-function-options,ban-alter-policy-condition,ban-alter-policy-roles,ban-alter-role-options,ban-alter-row-level-security,ban-alter-sequence-values,ban-alter-system-options,ban-alter-view-options,ban-detach-inheritance,ban-disable-trigger,ban-drop-index,ban-drop-policy,ban-drop-trigger,ban-replica-identity,ban-revoke \
  --exclude ban-concurrent-index-creation-in-transaction,dropping-foreign-key-constraint,prefer-robust-stmts,prefer-text-field,require-enum-value-ordering \
  migrations/001_init.sql
```

### Applying migrations

- **Go services (goose):** validate migrations offline with `goose -env none -dir migrations validate` and apply them in Go using `goose.NewProvider(goose.DialectPostgres, db, fsys, goose.WithSessionLocker(locker))` with `lock.NewPostgresSessionLocker` so two deploys cannot race.
- **TypeScript services (Drizzle):** generate SQL migrations with `drizzle-kit generate`, lint them with `scripts/check-migrations.sh drizzle`, and apply them with Drizzle's migrator (`migrate()` from `drizzle-orm/<driver>/migrator`, or `drizzle-kit migrate`) in one migrate job per deploy, never at replica startup. Never `drizzle-kit push`.

## Decisions

| # | Decision | Why |
| --- | --- | --- |
| 1 | **One migration history per database.** Go services apply migrations with `goose`; TypeScript services with Drizzle's migrator, on the SQL `drizzle-kit generate` writes. Never mix in another runner (`dbmate`, Atlas, `graphile-migrate`) or run `drizzle-kit push`. | Each runner tracks its own history table, and `drizzle-kit push` changes the database with no migration at all. |
| 2 | **Timeouts live in each migration.** `squawk`'s `require-lock-timeout` and `require-statement-timeout` stay on. | A migration that waits for a lock queues every query behind it; the file that takes the lock is where its limit is read and reviewed. |
| 3 | **No down migrations.** A `-- +goose Down` section fails `no-down`. | A Down section is code no test runs, and running one on a database with data loses what was written since the Up section ran. |
| 4 | **`timestamptz` and `bigint`**, in SQL (`squawk`'s `prefer-timestamp-tz`, `prefer-bigint-over-int`, `prefer-bigint-over-smallint`) and in Drizzle schemas (the TypeScript kit's `coding-kit/drizzle-column-types`). | A timestamp without a zone stores a wall-clock time from no known zone, and a 32-bit key runs out; catching it in the schema avoids rewriting generated SQL. |
| 5 | **`squawk` is the only migration linter.** Every one of its 79 rules is decided in [squawk.yaml](squawk.yaml). | One owner per finding. |
| 6 | **Database tests are templates** (UTC, role posture, query plans), each of which plants its violations first and fails unless it catches them. | 0 of 28 surveyed repos assert their runtime role or session time zone ([atlas](../../atlases/sql/README.md)). |
| 7 | **Migration lint stays offline.** The DB invariant templates run in the project's own database tests. | A static lint check that needs a live database gives a different answer on each machine. |
| 8 | **No query linter.** `sqlc` checks Go queries (`sqlc vet` with the kit's [sqlc.yaml](templates/sqlc.yaml)), and Drizzle builds TypeScript queries from the schema. | Both read the schema the migrations make, which a text linter does not. |
| 9 | **PostgreSQL only.** | Every rule above is PostgreSQL's. |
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
| [`drizzle-transaction`](RULES.md#drizzle-transaction) | the same statements in a Drizzle migration, which always runs in one transaction |
| [`no-transaction`](RULES.md#no-transaction) | a `NO TRANSACTION` file with anything other than `SET` and one non-transactional statement |
| [`migration-version`](RULES.md#migration-version) | two files in a folder with the same goose version |
| [`table-rewrite`](RULES.md#table-rewrite) | `VACUUM FULL` or `CLUSTER` on PostgreSQL 18 (`squawk`'s `prefer-repack` reports them from 19) |
| [`postgres-19`](RULES.md#postgres-19) | `REPACK` when targeting PostgreSQL 18 |
| [`set-expression`](RULES.md#set-expression) | `ALTER COLUMN ... SET EXPRESSION` |
| [`view-security-invoker`](RULES.md#view-security-invoker) | a `CREATE VIEW` without `WITH (security_invoker = true)`, or an `ALTER` that turns it off, which checks the view owner's permissions and row-level security instead of the caller's |
| [`all-rows`](RULES.md#all-rows) | a `DELETE` or an `UPDATE` with no `WHERE` of its own, also inside a `WITH` or a `DO` block. Write `WHERE true` when every row is meant |

The linters a project already runs hold the rest of the decisions, in its code:

| Check | Runs in | Fails on |
| --- | --- | --- |
| `coding-kit/drizzle-column-types` | Oxlint (TypeScript kit) | `timestamp()` without `withTimezone: true`; `integer()`, `smallint()`, `serial()`, `smallserial()` |
| `migrations` pick | Oxlint's `no-restricted-imports` (TypeScript kit) | an import of `dbmate` or `graphile-migrate` |
| `migrations` pick | `depguard` (Go kit) | an import of `golang-migrate`, Atlas, `sql-migrate` or `dbmate` |
| `gooselock` | Go analyzers (Go kit) | goose's package-level `Up`, `Down`, `Run`, ... or `NewProvider` without `WithSessionLocker` or `WithLocker`, outside tests |

No tool checks for `drizzle-kit push` in scripts and CI; decision 1 rules it out.

## Calls a project may notice

- **A Drizzle migration builds an index with a lock.** Drizzle's migrator runs every migration in one transaction, where `CONCURRENTLY` fails, so `require-concurrent-index-creation`, `-index-deletion`, `-partition-detach` and `-reindex` are off for Drizzle files. An index build on a large table blocks writes until it ends.
- **A concurrent build has no timeout.** For a `CONCURRENTLY` statement in a `NO TRANSACTION` file, set `lock_timeout` and `statement_timeout` to `0`: the build blocks no reads or writes, and a timeout that interrupts it leaves an `INVALID` index behind.
- **`prefer-robust-stmts` is off.** Its fix, `IF NOT EXISTS`, keeps the `INVALID` index a failed concurrent build left, so a retry reports success with no usable index.
- **`prefer-text-field` is off.** Its fix drops the length limit, and 3 of 5 surveyed configs turn it off.
- **`require-enum-value-ordering` is off.** `drizzle-kit` appends enum values without `AFTER`.
- **`ban-alter-generated-expression` is off.** It also reports every generated column added to a table, which breaks no insert that names its columns; `set-expression` keeps its other half.
- **`adding-not-nullable-field` and `constraint-missing-not-valid` stay on for 18 and 19.** Their fixes (a `CHECK` constraint; `NOT VALID` then `VALIDATE CONSTRAINT`) are safe on both.

## PostgreSQL 18 and 19

| Write | Not | Where |
| --- | --- | --- |
| `id uuid PRIMARY KEY DEFAULT uuidv7()` on a new table | `gen_random_uuid()` for a key the index sorts by | 18 |
| `ADD CONSTRAINT c NOT NULL col NOT VALID`, then `VALIDATE CONSTRAINT c` in the next migration | `SET NOT NULL` on a large table | 18 |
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

## Query rules (`sqlc vet`)

[templates/sqlc.yaml](templates/sqlc.yaml) is a `sqlc` configuration for Go on pgx v5 to copy to the repository root. `sqlc vet` runs its rules offline, with no database:

| Rule | Fails on |
| --- | --- |
| [`write-needs-where`](RULES.md#write-needs-where) | a query that starts with `UPDATE` or `DELETE` (after any comments) and has no `WHERE` outside its strings and comments. Write `WHERE true` when every row is meant. A `WHERE` inside a subquery or a CTE hides a missing one. The TypeScript kit's `drizzle-write-needs-where` holds the same rule for Drizzle. |

`go test -run TestSqlcVetTemplate ./kits/sql/` runs the pinned `sqlc` on [testdata/sqlc](testdata/sqlc) and checks which queries it reports.

## Database invariant templates

[templates/](templates) holds three SQL files to copy into your project's database tests and run with `psql -v ON_ERROR_STOP=1 -f` after applying migrations. Each plants its violations inside a rolled-back block and fails unless it catches them, then checks the live database. A failure raises SQLSTATE `KIT01`.

| Template | Run as | Fails when |
| --- | --- | --- |
| [utc.sql](templates/utc.sql) | the application's role | the session time zone is not UTC, or a column is `timestamp without time zone` (the `tstamp` of goose's own table passes) |
| [roles.sql](templates/roles.sql) | an administrator, with `PGOPTIONS='-c kit.runtime_role=<role>'` | the role is `SUPERUSER`, `BYPASSRLS`, `CREATEROLE`, `CREATEDB`, or `REPLICATION`, or a member of a role that is; reads or writes every table or the server's files; owns a table or is a member of its owner; has `TRUNCATE`, or `CREATE` on a schema or the database; has an MD5 password; or lacks its own `TimeZone`, `statement_timeout`, or `idle_in_transaction_session_timeout` (`0` in any unit is none, and what `ALTER ROLE … IN DATABASE` sets for this database wins) |
| [query-plans.sql](templates/query-plans.sql) | any role that reads the tables | a listed query's generic plan, with sequential scans off, does not use the index named for it |

`KIT_POSTGRES=1 go test -run TestTemplates ./kits/sql/` tests all three against PostgreSQL 18.7 and 19.0 in Docker (images pinned by digest).

## Known limits

- The script does not read SQL that a `DO` block runs from a string with `EXECUTE`, or the body of a function.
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
