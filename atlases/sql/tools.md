# Tools

The tools that lint, check and test SQL migrations and queries, as of 2026-12-15. Snapshot basis and method: [README.md](README.md).

- Versions and dates come from the GitHub REST API (`/releases/latest`, or `/tags` where a project publishes no release) on 2026-12-15.
- Source links are pinned to the release tag named in each section. Line numbers refer to that tag.
- "Offline" answers one question: can the tool do its main job with no database server and no network? A tool that needs a "dev database" or a live server is not offline, even when that server runs in a local container.
- "False-positive record" counts GitHub issues and pull requests in the tool's own repository with "false positive" in the title (`search/issues`, `in:title`), all and still open, on 2026-12-15. A count is a signal of how often users report one, not a rate.
- "Refusable" answers: does the tool have a flag or key that makes it ignore suppression comments written in the scanned file?

## Summary

| Tool | Reads | Version (date) | License | Rules | Offline | Inline suppression | Refusable | False positives in title (open) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [squawk](#squawk) | PostgreSQL migration files | v2.75.0 (2026-12-07) | Apache-2.0 OR MIT | 78 names: 51 on, 27 opt-in | yes | `-- squawk-ignore <rules>`, `-- squawk-ignore-file` | no | 10 (0) |
| [sqlfluff](#sqlfluff) | SQL in 51 dialects, with Jinja and dbt templating | 4.6.0 (2026-12-03) | MIT | 81 | yes | `-- noqa` | yes: `disable_noqa` | 93 (2) |
| [sqruff](#sqruff) | SQL in 27 dialects | v0.44.0 (2026-10-30) | Apache-2.0 | 78, sqlfluff codes | yes | `-- noqa` | yes: `disable_noqa` | 10 (1) |
| [Postgres Language Server](#postgres-language-server) (`pgls`) | PostgreSQL files and a live database | 0.28.2 (2026-10-14) | MIT | 63 file rules; 23 database rules | file rules yes; `typecheck` rules and database rules no | `-- pgls-ignore <rule>: <reason>` | not checked | 8 (0) |
| [eugene](#eugene) | PostgreSQL migration files | 0.8.5 (2026-12-11) | MIT | 15 hints: 12 in `lint`, 12 in `trace` | `lint` yes; `trace` needs a server | `-- eugene: ignore [ids]` | not checked | 0 (0) |
| [Atlas `migrate lint`](#atlas) | a migration directory, replayed on a dev database | v1.4.0 (2026-11-17) | Apache-2.0 source; the standard binary is under the Atlas MSA | 10 codes in the open-source analyzers; more in Pro | no: `--dev-url` is required | `atlas:nolint` directive, file or statement | not checked | not counted |
| [pgTAP](#pgtap) | tests run inside PostgreSQL | v1.3.4 (2025-10-04) | PostgreSQL | 223 documented assertion functions | no | — | — | not counted |
| [`sqlc vet`](#sqlc-vet) | queries in a sqlc project | v1.31.1 (2026-04-22) | MIT | user-written CEL rules plus `sqlc/db-prepare` | CEL rules on query text yes; `EXPLAIN` rules and `sqlc/db-prepare` no | `/* @sqlc-vet-disable [rules] */` | no | 1 (1) |
| [`drizzle-kit check`](#drizzle-kit-check) | the Drizzle migrations folder | 1.0.0-rc.6 (2026-11-20, npm tag `rc`) | MIT | no rule list: snapshot-chain conflicts | yes | `--ignore-conflicts` flag (not for PostgreSQL) | — | not counted |
| [strong_migrations](#strong_migrations) | Rails migrations as they run | v3.0.0 (tag) | MIT | 26 listed checks plus 1 opt-in | needs the app's database | `safety_assured { }` | no | 1 (0) |
| [django-migration-linter](#django-migration-linter) | Django migrations, through `sqlmigrate` | v7.0.0 (2026-11-15) | Apache-2.0 | 17 codes | needs Django settings; SQL from `sqlmigrate` | `linter.IgnoreMigration()` in the migration; `--ignore-name` | not checked | could not search (repository moved) |
| [splinter](#splinter) | a live PostgreSQL catalog | 2026.11.0 (2026-11-17) | PostgreSQL | 31 lint queries | no | — | — | 3 (1) |
| [pgspot](#pgspot) | extension scripts and other SQL | 0.9.4 (2026-10-19) | PostgreSQL | 18 codes | yes | not checked | not checked | not counted |
| [skeema `lint`](#skeema) | MySQL and MariaDB `CREATE` files | v1.14.2 (2026-10-29) | Apache-2.0 | 20 check files | no: runs the files on a MySQL server | not checked | not checked | not counted |

The [last section](#other-tools-surveyed-repos-or-docs-name) lists migration runners and schema-change tools that surveyed repos or practitioners name, with versions, and no rule list.

## squawk

[sbdchd/squawk](https://github.com/sbdchd/squawk) parses PostgreSQL and lints each file for statements that lock, rewrite, break running clients or fail on retry.

- **Release.** [v2.75.0](https://github.com/sbdchd/squawk/releases/tag/v2.75.0), published 2026-12-07, commit `266ec88b`. License `Apache-2.0 OR MIT` ([Cargo.toml L10](https://github.com/sbdchd/squawk/blob/v2.75.0/Cargo.toml#L10)). Rust. The kit pins this version today ([kits/repo/tools/tools.tsv](../../kits/repo/tools/tools.tsv)).
- **Rules.** The `Rule` enum has 78 variants ([lib.rs L85-L165](https://github.com/sbdchd/squawk/blob/v2.75.0/crates/squawk_linter/src/lib.rs#L85-L165)). `is_opt_in` lists 27 of them, which run only when a config includes them ([L170-L202](https://github.com/sbdchd/squawk/blob/v2.75.0/crates/squawk_linter/src/lib.rs#L170-L202)). `require-timeout-settings` is one of the 27 and is a deprecated alias for two rules that are on by default ([L205-L212](https://github.com/sbdchd/squawk/blob/v2.75.0/crates/squawk_linter/src/lib.rs#L205-L212)). A parse error is reported as `syntax-error`, which is not in the enum.
- **No list command.** squawk prints no rule list. The table below is read from the enum and from the docs page of each rule at the tag.
- **PostgreSQL version.** squawk lints for PostgreSQL 15.0 unless told otherwise ([version.rs](https://github.com/sbdchd/squawk/blob/v2.75.0/crates/squawk_linter/src/version.rs)). Three rules change with the version (last column).
- **Configuration.** `.squawk.toml` keys: `excluded_rules`, `included_rules`, `excluded_paths`, `pg_version`, `assume_in_transaction`, and `upload_to_github.fail_on_violations` ([config.rs L19-L33](https://github.com/sbdchd/squawk/blob/v2.75.0/crates/squawk/src/config.rs#L19-L33)).
- **Reporters.** `tty`, `gcc`, `json`, `gitlab` ([main.rs L132-L138](https://github.com/sbdchd/squawk/blob/v2.75.0/crates/squawk/src/main.rs#L132-L138)). No SARIF.
- **Inline suppression.** `squawk-ignore` and `squawk-ignore-file`, with an optional `-- reason` ([ignore.rs L24-L39](https://github.com/sbdchd/squawk/blob/v2.75.0/crates/squawk_linter/src/ignore.rs#L24-L39)). No flag turns them off. The SQL kit refuses `squawk-ignore` comments in [check-migrations.sh](../../kits/sql/scripts/check-migrations.sh).
- **Network.** `squawk` lint reads files only. The `upload-to-github` subcommand posts a comment to a pull request ([cmd.rs L140](https://github.com/sbdchd/squawk/blob/v2.75.0/crates/squawk/src/cmd.rs#L140)).
- **False positives.** 10 issues and pull requests with "false positive" in the title, all closed. Examples: [#693](https://github.com/sbdchd/squawk/issues/693) `constraint-missing-not-valid` on `ADD PRIMARY KEY USING INDEX` (2025-10-17, fixed by [#694](https://github.com/sbdchd/squawk/pull/694)); [#1189](https://github.com/sbdchd/squawk/issues/1189) `require-table-schema` on temporary tables (2026-06-06, fixed by [#1191](https://github.com/sbdchd/squawk/pull/1191)); [#673](https://github.com/sbdchd/squawk/issues/673) `require-timeout-settings` on `CREATE TABLE` (2025-10-03).
- **Surveyed use.** 7 of the 28 surveyed repos run squawk ([repos.md](repos.md)). Their `.squawk.toml` exclusions are tallied in [recurring-checks.md](recurring-checks.md#excluded-squawk-rules).

Every rule at v2.75.0, in enum order. "Default" is `on` unless `is_opt_in` names the rule. "Says" is the first sentence of the rule's docs page at the tag, verbatim; `[x][]` reference links are shown as their text.

| Rule | Default | Says (first sentence of the docs page) | PostgreSQL version |
| --- | --- | --- | --- |
| [`require-concurrent-index-creation`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/require-concurrent-index-creation.md) | on | During a normal index creation, table updates are blocked, but reads are still allowed. |  |
| [`require-concurrent-index-deletion`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/require-concurrent-index-deletion.md) | on | A normal `DROP INDEX` acquires an `ACCESS EXCLUSIVE` lock on the table, blocking other accesses until the index drop can be completed. |  |
| [`constraint-missing-not-valid`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/constraint-missing-not-valid.md) | on | By default new constraints require a table scan and block writes to the table while that scan occurs. |  |
| [`adding-field-with-default`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/adding-field-with-default.md) | on | Adding a field with a default can cause table rewrites, which will take an [`ACCESS EXCLUSIVE`](https://www.postgresql.org/docs/10/sql-altertable.html#SQL-ALTERTABLE-NOTES) lock on the table, blocking reads / writes while the statement is running. | 11+: a non-volatile default passes; 18+: a virtual generated column passes ([source](https://github.com/sbdchd/squawk/blob/v2.75.0/crates/squawk_linter/src/rules/adding_field_with_default.rs#L75-L139)) |
| [`adding-foreign-key-constraint`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/adding-foreign-key-constraint.md) | on | Adding a foreign key constraint requires a table scan and a `SHARE ROW EXCLUSIVE` lock on both tables, which blocks writes to each table. |  |
| [`changing-column-type`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/changing-column-type.md) | on | Changing a column type requires an `ACCESS EXCLUSIVE` lock on the table which blocks reads and writes while the table is rewritten. |  |
| [`adding-not-nullable-field`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/adding-not-nullable-field.md) | on | Use a check constraint instead of setting a column as `NOT NULL`. | 12+: passes after a validated `CHECK (col IS NOT NULL)` ([source](https://github.com/sbdchd/squawk/blob/v2.75.0/crates/squawk_linter/src/rules/adding_not_null_field.rs#L50-L110)) |
| [`adding-serial-primary-key-field`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/adding-serial-primary-key-field.md) | on | Adding a primary key constraint requires an `ACCESS EXCLUSIVE` lock that will block all reads and writes to the table while the primary key index is built. |  |
| [`renaming-column`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/renaming-column.md) | on | Renaming a table, foreign table, view, or materialized view column or a composite type attribute may break existing clients. |  |
| [`renaming-table`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/renaming-table.md) | on | Renaming a table may break existing clients that depend on the old table name. |  |
| [`disallowed-unique-constraint`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/disallowed-unique-constraint.md) | on | Adding a `UNIQUE` constraint requires an `ACCESS EXCLUSIVE` lock which blocks reads and writes to the table while the index is built. |  |
| [`ban-drop-database`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-drop-database.md) | on | Dropping a database may break existing clients. |  |
| [`prefer-bigint-over-int`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/prefer-bigint-over-int.md) | on | Using 32 bit integer fields can result in hitting the max int limit. |  |
| [`prefer-bigint-over-smallint`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/prefer-bigint-over-smallint.md) | on | Using 16 bit integer fields can result in hitting the max `smallint` limit. |  |
| [`prefer-identity`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/prefer-identity.md) | on | Serial types make permissions and schema management difficult. |  |
| [`prefer-repack`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/prefer-repack.md) | on | `vacuum full` and `cluster` both require an `ACCESS EXCLUSIVE` lock which blocks reads and writes to the table. | Reports only from 19 ([source](https://github.com/sbdchd/squawk/blob/v2.75.0/crates/squawk_linter/src/rules/prefer_repack.rs#L61)) |
| [`prefer-robust-stmts`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/prefer-robust-stmts.md) | on | A non-robust migration that fails after partially applying may fail again when retried. |  |
| [`prefer-text-field`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/prefer-text-field.md) | on | Changing the size of a `varchar` field requires an `ACCESS EXCLUSIVE` lock, that will prevent all reads and writes to the table. |  |
| [`prefer-timestamp-tz`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/prefer-timestamptz.md) | on | When Postgres stores a datetime in a `timestamp` field, Postgres drops the UTC offset. |  |
| [`ban-char-field`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-char-field.md) | on | Using `character` is likely a mistake and should almost always be replaced by `text` or `varchar`. |  |
| [`ban-drop-column`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-drop-column.md) | on | Dropping a table or foreign table column or a composite type attribute may break existing clients. |  |
| [`ban-drop-table`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-drop-table.md) | on | Dropping a table or foreign table may break existing clients. |  |
| [`ban-drop-not-null`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-drop-not-null.md) | on | Dropping a `NOT NULL` constraint on a table column, foreign table column, or domain may break existing clients. |  |
| [`transaction-nesting`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/transaction-nesting.md) | on | PostgreSQL doesn't support transactions that are nested inside of each other. |  |
| [`adding-required-field`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/adding-required-field.md) | on | Make new columns optional when adding them to an existing table. |  |
| [`ban-concurrent-index-creation-in-transaction`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-concurrent-index-creation-in-transaction.md) | on | While regular index creation can happen inside a transaction, this is not allowed when the `CONCURRENTLY` option is used. |  |
| `unused-ignore` | on | No docs page. Reports a name in a `squawk-ignore` comment that is not a rule, as "unknown name" ([ignore.rs L107-L111](https://github.com/sbdchd/squawk/blob/v2.75.0/crates/squawk_linter/src/ignore.rs#L107-L111)). `TryFrom` has no arm for it, so a config cannot name it. |  |
| [`ban-create-domain-with-constraint`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-create-domain-with-constraint.md) | on | Postgres domains, which associate a data type with an optional check constraint, have poor support for online migrations when associated with a check constraint. |  |
| [`ban-alter-domain-with-add-constraint`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-alter-domain-with-add-constraint.md) | on | Postgres domains, which associate a data type with an optional check constraint, have poor support for online migrations when associated with a check constraint. |  |
| [`ban-truncate-cascade`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-truncate-cascade.md) | on | Using `TRUNCATE`'s `CASCADE` option will truncate any tables that are also foreign-keyed to the specified tables. |  |
| [`require-timeout-settings`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/require-timeout-settings.md) | opt-in | No description of its own: a deprecated alias that expands to `require-lock-timeout` and `require-statement-timeout` ([lib.rs L205-L212](https://github.com/sbdchd/squawk/blob/v2.75.0/crates/squawk_linter/src/lib.rs#L205-L212)). |  |
| [`ban-uncommitted-transaction`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-uncommitted-transaction.md) | on | If you start a transaction and forget to add a `commit` statement, then the migration will run successfully, but it [won't have actually applied the changes](https://github.com/sbdchd/squawk/issues/697#issue-3570671498). |  |
| [`require-enum-value-ordering`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/require-enum-value-ordering.md) | on | Using `ALTER TYPE ... |  |
| [`require-table-schema`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/require-table-schema.md) | opt-in | Without an explicit schema, Postgres uses the `search_path` when looking up tables and similar objects. |  |
| [`identifier-too-long`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/identifier-too-long.md) | on | Postgres will truncate identifiers longer than 63 bytes and return a notice. |  |
| [`require-concurrent-partition-detach`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/require-concurrent-partition-detach.md) | on | Detaching a partition via `ALTER TABLE t DETACH PARTITION y;` requires an `ACCESS EXCLUSIVE` lock, which prevents reads and writes to the table. |  |
| [`require-concurrent-reindex`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/require-concurrent-reindex.md) | on | `REINDEX` without `CONCURRENTLY` requires an `ACCESS EXCLUSIVE` lock on the index's table, blocking reads and writes. |  |
| [`require-lock-timeout`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/require-lock-timeout.md) | on | You must configure a `lock_timeout` to safely apply migrations. |  |
| [`require-statement-timeout`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/require-statement-timeout.md) | on | A `statement_timeout` helps prevent long migrations that consume too many database resources. |  |
| [`ban-duplicate-column-assignments`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-duplicate-column-assignments.md) | on | Assigning/declaring a column more than once results in a runtime error in Postgres. |  |
| [`ban-drop-view`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-drop-view.md) | on | Dropping a view or materialized view may break existing clients. |  |
| [`ban-drop-function`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-drop-function.md) | on | Dropping a function, procedure, routine, or aggregate may break existing clients. |  |
| [`ban-drop-type`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-drop-type.md) | on | Dropping a type, cast, operator, operator class, or operator family may break existing clients. |  |
| [`ban-drop-default`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-drop-default.md) | on | Dropping a table, foreign table, view column, or domain default may break existing clients. |  |
| [`ban-drop-trigger`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-drop-trigger.md) | opt-in | Dropping a trigger may silently change behavior for existing clients. |  |
| [`ban-drop-schema`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-drop-schema.md) | on | Dropping a schema may break existing clients. |  |
| [`ban-drop-sequence`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-drop-sequence.md) | on | Dropping a sequence may break existing clients. |  |
| [`ban-drop-domain`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-drop-domain.md) | on | Clients that use a dropped domain in casts or parameters fail. |  |
| [`ban-drop-constraint`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-drop-constraint.md) | on | Dropping a table, foreign table, or domain constraint, or setting a table constraint to `NOT ENFORCED`, removes a guarantee that clients can depend on. |  |
| [`ban-drop-generated-expression`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-drop-generated-expression.md) | on | Detects `ALTER TABLE ... |  |
| [`renaming-object`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/renaming-object.md) | on | Clients that use an old object name or enum value can fail after a rename. |  |
| [`ban-set-schema`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-set-schema.md) | on | Moving an object to another schema may break existing clients that use its old schema-qualified name. |  |
| [`ban-alter-identity`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-alter-identity.md) | on | Changing identity can make inserts with explicit or omitted values fail. |  |
| [`ban-drop-extension`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-drop-extension.md) | on | `DROP EXTENSION` removes the extension and its objects. |  |
| [`ban-alter-generated-expression`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-alter-generated-expression.md) | opt-in | Adding a generated column changes the result shape for strict `SELECT *` decoders and can affect positional inserts. |  |
| [`ban-drop-index`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-drop-index.md) | opt-in | Dropping an index can remove a unique or exclusion guarantee or change query plans for existing clients. |  |
| [`ban-set-default`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-set-default.md) | opt-in | A changed default can make existing clients write different values when they omit a column of a table, foreign table, or view, or a domain value. |  |
| [`ban-disable-trigger`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-disable-trigger.md) | opt-in | Disabling or enabling a trigger or rule, or enabling replica-only or always firing, can change data or reject access for existing clients. |  |
| [`ban-replica-identity`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-replica-identity.md) | opt-in | Changing replica identity changes the row data available to logical replication consumers. |  |
| [`ban-drop-policy`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-drop-policy.md) | opt-in | Dropping a policy or rule changes access or rewrite behavior for existing clients. |  |
| [`ban-revoke`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-revoke.md) | opt-in | Revoking privileges, removing role membership with `ALTER GROUP ... |  |
| [`ban-replace-view-function`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-replace-view-function.md) | opt-in | `CREATE OR REPLACE` on a view, function, procedure, trigger, rule, or aggregate can change returned values or side effects for existing clients without changing their SQL. |  |
| [`ban-alter-policy-condition`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-alter-policy-condition.md) | opt-in | `ALTER POLICY` with `USING` or `WITH CHECK` changes which rows existing clients can read or write. |  |
| [`ban-alter-policy-roles`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-alter-policy-roles.md) | opt-in | `ALTER POLICY ... |  |
| [`ban-create-policy`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-create-policy.md) | opt-in | `CREATE POLICY` can change access for existing clients when row level security is enabled. |  |
| [`ban-alter-function-options`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-alter-function-options.md) | opt-in | `ALTER FUNCTION`, `ALTER PROCEDURE`, and `ALTER ROUTINE` options can change execution behavior or security for existing clients that call them. |  |
| [`ban-alter-view-options`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-alter-view-options.md) | opt-in | `ALTER VIEW ... |  |
| [`ban-alter-role-options`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-alter-role-options.md) | opt-in | `ALTER ROLE` and its alias `ALTER USER` can change access or behavior for existing clients that use the role. |  |
| [`ban-alter-database-options`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-alter-database-options.md) | opt-in | `ALTER DATABASE` options and configuration changes can change connection behavior, name resolution, or results for existing clients in the database. |  |
| [`ban-alter-row-level-security`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-alter-row-level-security.md) | opt-in | `ALTER TABLE` with `ENABLE`, `DISABLE`, `FORCE`, or `NO FORCE ROW LEVEL SECURITY` changes access for existing clients. |  |
| [`ban-new-write-restriction`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-new-write-restriction.md) | opt-in | New table, foreign-table, and domain constraints, `NOT VALID` constraints, `SET NOT NULL`, named `NOT NULL` constraints, constrained added columns (including inline primary keys), changed constraint timing, and unique indexes (including `CONCURRENTLY`) can reject writes from existing clients. |  |
| [`ban-add-enum-value`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-add-enum-value.md) | opt-in | A new enum value can reach existing clients that do not handle it. |  |
| [`ban-add-composite-attribute`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-add-composite-attribute.md) | opt-in | A new composite attribute changes the structure of values that existing clients receive and can break positional composite input. |  |
| [`ban-add-column`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-add-column.md) | opt-in | Adding a column to an existing table or foreign table changes the shape of `SELECT *` results and can break positional inserts from existing clients. |  |
| [`ban-detach-inheritance`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-detach-inheritance.md) | opt-in | `DETACH PARTITION` and `NO INHERIT` change which rows existing clients access through a parent table. |  |
| [`ban-alter-sequence-values`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-alter-sequence-values.md) | opt-in | Changes to standalone and identity sequence options can reissue identifiers or change the range of values that existing clients receive. |  |
| [`ban-alter-system-options`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-alter-system-options.md) | opt-in | `ALTER SYSTEM SET` and `ALTER SYSTEM RESET` change server configuration for every database and every client. |  |
| [`ban-alter-extension`](https://github.com/sbdchd/squawk/blob/v2.75.0/docs/docs/ban-alter-extension.md) | opt-in | `ALTER EXTENSION ... |  |

## sqlfluff

[sqlfluff/sqlfluff](https://github.com/sqlfluff/sqlfluff) is a dialect-aware SQL linter and formatter with templating (Jinja, dbt, Python placeholders).

- **Release.** [4.6.0](https://github.com/sqlfluff/sqlfluff/releases/tag/4.6.0), published 2026-12-03, commit `b623d89`. MIT ([pyproject.toml L18](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/pyproject.toml#L18)). Python.
- **Rules.** 81 `Rule_*` classes under [`src/sqlfluff/rules`](https://github.com/sqlfluff/sqlfluff/tree/4.6.0/src/sqlfluff/rules). 29 are in the `core` group. The default config runs `rules = all` ([default_config.cfg L18](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/core/default_config.cfg#L18)). 10 rules read a `force_enable` key whose default is `False`; those stay off (or off outside the dialect they target) unless a config sets it.
- **Kinds of rules.** By group: layout 15, convention 13, structure 12, aliasing 10, ambiguous 9, references 7, capitalisation 5, tsql 5, postgres 2, bigquery 1, jinja 1, oracle 1. Layout, capitalisation and most convention rules are formatting and naming. The rules that report a likely wrong result are few: `AM04` (unknown column count), `AM07` (set query column counts differ), `AM08` (implicit cross join), `AM09` (`LIMIT`/`OFFSET` without `ORDER BY`), `RF01` (reference not in `FROM`), `ST11` (joined table not referenced).
- **PostgreSQL migration rules.** `PG01` `postgres.excessive_locks` flags `CREATE INDEX`, `DROP INDEX`, `REINDEX` and `REFRESH MATERIALIZED VIEW` without `CONCURRENTLY`, and excludes `CREATE UNIQUE INDEX` ([PG01.py L15-L27](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/postgres/PG01.py#L15-L27)). `PG02` `postgres.not_valid_foreign_key` flags a foreign key added without `NOT VALID`. Both are off unless `force_enable = True`.
- **Inline suppression.** `-- noqa` and `-- noqa: <codes>`. `disable_noqa = True` ignores them; `disable_noqa_except` keeps a list ([default_config.cfg L46-L50](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/core/default_config.cfg#L46-L50)).
- **Offline.** Yes. The dbt templater needs a dbt project and its profile.
- **False positives.** 93 issues and pull requests with "false positive" in the title, 2 open. Surveyed repos point at specific ones in their config: PrairieLearn's `.sqlfluff` excludes rules with "False positives with to_jsonb(ALIAS). See https://github.com/sqlfluff/sqlfluff/issues/7235" and "False positive -- see https://github.com/sqlfluff/sqlfluff/issues/7234" ([.sqlfluff L9, L40](https://github.com/PrairieLearn/PrairieLearn/blob/8938f3e9699f14c121ae89c1a40403186da24aac/.sqlfluff#L9)).
- **Surveyed use.** 3 of the 28 surveyed repos run sqlfluff in CI or `make lint` ([repos.md](repos.md)): PrairieLearn, MIT-LCP/mimic-code and mergestat/mergestat. mimic-code turns on `core` plus `layout.commas` and sets capitalisation policies; it reports with `--nofail` as annotations.

Every rule at 4.6.0. "Core" is whether `groups` names `core`. "`force_enable`" marks the rules that read that key (default `False`). "Says" is the first line of the class docstring, verbatim.

| Code | Name | Core | `force_enable` | Says |
| --- | --- | --- | --- | --- |
| [AL01](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/aliasing/AL01.py#L11) | `aliasing.table` | no |  | Implicit/explicit aliasing of table. |
| [AL02](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/aliasing/AL02.py#L9) | `aliasing.column` | yes |  | Implicit/explicit aliasing of columns. |
| [AL03](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/aliasing/AL03.py#L10) | `aliasing.expression` | yes |  | Column expression without alias. Use explicit `AS` clause. |
| [AL04](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/aliasing/AL04.py#L34) | `aliasing.unique.table` | yes |  | Table aliases should be unique within each clause. |
| [AL05](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/aliasing/AL05.py#L38) | `aliasing.unused` | yes |  | Tables should not be aliased if that alias is not used. |
| [AL06](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/aliasing/AL06.py#L10) | `aliasing.length` | yes |  | Enforce table alias lengths in from clauses and join conditions. |
| [AL07](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/aliasing/AL07.py#L22) | `aliasing.forbid` | no | yes | Avoid table aliases in from clauses and join conditions. |
| [AL08](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/aliasing/AL08.py#L10) | `aliasing.unique.column` | yes |  | Column aliases should be unique within each clause. |
| [AL09](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/aliasing/AL09.py#L10) | `aliasing.self_alias.column` | yes |  | Column aliases should not alias to itself, i.e. self-alias. |
| [AL10](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/aliasing/AL10.py#L8) | `aliasing.required` | yes |  | Derived tables must have an alias. |
| [AM01](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/ambiguous/AM01.py#L11) | `ambiguous.distinct` | yes |  | Ambiguous use of `DISTINCT` in a `SELECT` statement with `GROUP BY`. |
| [AM02](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/ambiguous/AM02.py#L8) | `ambiguous.union` | yes |  | `UNION [DISTINCT\|ALL]` is preferred over just `UNION`. |
| [AM03](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/ambiguous/AM03.py#L17) | `ambiguous.order_by` | no |  | Ambiguous ordering directions for columns in order by clause. |
| [AM04](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/ambiguous/AM04.py#L34) | `ambiguous.column_count` | no |  | Query produces an unknown number of result columns. |
| [AM05](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/ambiguous/AM05.py#L10) | `ambiguous.join` | no |  | Join clauses should be fully qualified. |
| [AM06](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/ambiguous/AM06.py#L10) | `ambiguous.column_references` | yes |  | Inconsistent column references in `GROUP BY/ORDER BY` clauses. |
| [AM07](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/ambiguous/AM07.py#L10) | `ambiguous.set_columns` | no |  | Queries within set query produce different numbers of columns. |
| [AM08](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/ambiguous/AM08.py#L10) | `ambiguous.join_condition` | no |  | Implicit cross join detected. |
| [AM09](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/ambiguous/AM09.py#L9) | `ambiguous.order_by_limit` | no |  | Use of LIMIT and OFFSET without ORDER BY may lead to non-deterministic results. |
| [BQ01](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/bigquery/BQ01.py#L9) | `bigquery.forbid_with_expressions` | no |  | Forbid BigQuery `WITH` expressions. |
| [CP01](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/capitalisation/CP01.py#L27) | `capitalisation.keywords` | yes |  | Inconsistent capitalisation of keywords. |
| [CP02](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/capitalisation/CP02.py#L12) | `capitalisation.identifiers` | no |  | Inconsistent capitalisation of unquoted identifiers. |
| [CP03](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/capitalisation/CP03.py#L18) | `capitalisation.functions` | no |  | Inconsistent capitalisation of function names. |
| [CP04](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/capitalisation/CP04.py#L17) | `capitalisation.literals` | no |  | Inconsistent capitalisation of boolean/null literal. |
| [CP05](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/capitalisation/CP05.py#L10) | `capitalisation.types` | yes |  | Inconsistent capitalisation of datatypes. |
| [CV01](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/convention/CV01.py#L11) | `convention.not_equal` | no |  | Consistent usage of `!=` or `<>` for "not equal to" operator. |
| [CV02](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/convention/CV02.py#L10) | `convention.coalesce` | no |  | Use `COALESCE` instead of `IFNULL` or `NVL`. |
| [CV03](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/convention/CV03.py#L11) | `convention.select_trailing_comma` | yes |  | Trailing commas within select clause. |
| [CV04](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/convention/CV04.py#L11) | `convention.count_rows` | yes |  | Use consistent syntax to express "count number of rows". |
| [CV05](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/convention/CV05.py#L13) | `convention.is_null` | yes |  | Comparisons with NULL should use "IS" or "IS NOT". |
| [CV06](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/convention/CV06.py#L21) | `convention.terminator` | no |  | Statements must end with a semi-colon. |
| [CV07](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/convention/CV07.py#L8) | `convention.statement_brackets` | no |  | Top-level statements should not be wrapped in brackets. |
| [CV08](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/convention/CV08.py#L9) | `convention.left_join` | no |  | Use `LEFT JOIN` instead of `RIGHT JOIN`. |
| [CV09](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/convention/CV09.py#L15) | `convention.blocked_words` | no |  | Block a list of configurable words from being used. |
| [CV10](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/convention/CV10.py#L13) | `convention.quoted_literals` | no | yes | Consistent usage of preferred quotes for quoted literals. |
| [CV11](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/convention/CV11.py#L30) | `convention.casting_style` | no |  | Enforce consistent type casting style. |
| [CV12](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/convention/CV12.py#L23) | `convention.join_condition` | no |  | Use `JOIN ... ON ...` instead of `WHERE ...` for join conditions. |
| [CV13](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/convention/CV13.py#L10) | `convention.last_select_star` | no | yes | The final `SELECT` of a CTE model should be `SELECT * FROM ...`. |
| [JJ01](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/jinja/JJ01.py#L9) | `jinja.padding` | yes |  | Jinja tags should have a single whitespace on either side. |
| [LT01](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/layout/LT01.py#L10) | `layout.spacing` | yes |  | Inappropriate Spacing. |
| [LT02](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/layout/LT02.py#L8) | `layout.indent` | yes |  | Incorrect Indentation. |
| [LT03](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/layout/LT03.py#L11) | `layout.operators` | no |  | Operators should follow a standard for being before/after newlines. |
| [LT04](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/layout/LT04.py#L9) | `layout.commas` | no |  | Leading/Trailing comma enforcement. |
| [LT05](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/layout/LT05.py#L12) | `layout.long_lines` | yes |  | Line is too long. |
| [LT06](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/layout/LT06.py#L8) | `layout.functions` | yes |  | Function name not immediately followed by parenthesis. |
| [LT07](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/layout/LT07.py#L12) | `layout.cte_bracket` | yes |  | `WITH` clause closing bracket should be on a new line. |
| [LT08](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/layout/LT08.py#L11) | `layout.cte_newline` | yes |  | Blank line expected but not found after CTE closing bracket. |
| [LT09](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/layout/LT09.py#L25) | `layout.select_targets` | no |  | Select targets should be on a new line unless there is only one select target. |
| [LT10](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/layout/LT10.py#L11) | `layout.select_modifiers` | yes |  | `SELECT` modifiers (e.g. `DISTINCT`) must be on the same line as `SELECT`. |
| [LT11](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/layout/LT11.py#L8) | `layout.set_operators` | yes |  | Set operators should be surrounded by newlines. |
| [LT12](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/layout/LT12.py#L36) | `layout.end_of_file` | yes |  | Files must end with a single trailing newline. |
| [LT13](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/layout/LT13.py#L10) | `layout.start_of_file` | no |  | Files must not begin with newlines or whitespace. |
| [LT14](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/layout/LT14.py#L10) | `layout.keyword_newline` | no |  | Keyword clauses should follow a standard for being before/after newlines. |
| [LT15](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/layout/LT15.py#L24) | `layout.newlines` | no |  | Too many consecutive blank lines. |
| [OR01](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/oracle/OR01.py#L9) | `oracle.empty_batch` | no |  | Remove empty batches. |
| [PG01](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/postgres/PG01.py#L14) | `postgres.excessive_locks` | no | yes | Avoid excessive locks in PostgreSQL DDL statements. |
| [PG02](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/postgres/PG02.py#L14) | `postgres.not_valid_foreign_key` | no | yes | Create PostgreSQL foreign keys as `NOT VALID` before validating. |
| [RF01](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/references/RF01.py#L40) | `references.from` | yes | yes | References cannot reference objects not present in `FROM` clause. |
| [RF02](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/references/RF02.py#L14) | `references.qualification` | no |  | References should be qualified if select has more than one referenced table/view. |
| [RF03](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/references/RF03.py#L41) | `references.consistent` | no | yes | Column references should be qualified consistently in single table statements. |
| [RF04](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/references/RF04.py#L12) | `references.keywords` | no |  | Keywords should not be used as identifiers. |
| [RF05](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/references/RF05.py#L12) | `references.special_chars` | no |  | Do not use special characters in identifiers. |
| [RF06](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/references/RF06.py#L26) | `references.quoting` | no |  | Unnecessary quoted identifier. |
| [RF07](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/references/RF07.py#L23) | `references.window_alias` | no | yes | Do not reference a column alias inside its own `OVER` clause. |
| [ST01](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/structure/ST01.py#L10) | `structure.else_null` | no |  | Do not specify `else null` in a case when statement (redundant). |
| [ST02](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/structure/ST02.py#L36) | `structure.simple_case` | no |  | Unnecessary `CASE` statement. |
| [ST03](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/structure/ST03.py#L29) | `structure.unused_cte` | yes |  | Query defines a CTE (common-table expression) but does not use it. |
| [ST04](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/structure/ST04.py#L12) | `structure.nested_case` | no |  | Nested `CASE` statement in `ELSE` clause could be flattened. |
| [ST05](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/structure/ST05.py#L58) | `structure.subquery` | no |  | Join/From clauses should not contain subqueries. Use CTEs instead. |
| [ST06](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/structure/ST06.py#L26) | `structure.column_order` | no |  | Select wildcards then simple targets before calculations and aggregates. |
| [ST07](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/structure/ST07.py#L20) | `structure.using` | no |  | Prefer specifying join keys instead of using `USING`. |
| [ST08](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/structure/ST08.py#L12) | `structure.distinct` | yes |  | `DISTINCT` used with parentheses. |
| [ST09](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/structure/ST09.py#L16) | `structure.join_condition_order` | no |  | Joins should list the table referenced earlier/later first. |
| [ST10](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/structure/ST10.py#L9) | `structure.constant_expression` | no |  | Redundant constant expression. |
| [ST11](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/structure/ST11.py#L18) | `structure.unused_join` | no |  | Joined table not referenced in query. |
| [ST12](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/structure/ST12.py#L15) | `structure.consecutive_semicolons` | no |  | Consecutive semicolons detected. |
| [TQ01](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/tsql/TQ01.py#L9) | `tsql.sp_prefix` | no |  | `SP_` prefix should not be used for user-defined stored procedures in T-SQL. |
| [TQ02](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/tsql/TQ02.py#L16) | `tsql.procedure_begin_end` | no |  | Procedure bodies with multiple statements should be wrapped in BEGIN/END. |
| [TQ03](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/tsql/TQ03.py#L9) | `tsql.empty_batch` | no |  | Remove empty batches. |
| [TQ04](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/tsql/TQ04.py#L11) | `tsql.prefer_as_alias` | no | yes | Prefer ANSI-style `AS` aliasing over `alias = expression` in T-SQL. |
| [TQ05](https://github.com/sqlfluff/sqlfluff/blob/4.6.0/src/sqlfluff/rules/tsql/TQ05.py#L18) | `tsql.if_while_begin_end` | no | yes | `IF`, `ELSE` and `WHILE` bodies should be wrapped in `BEGIN`/`END`. |

## sqruff

[quarylabs/sqruff](https://github.com/quarylabs/sqruff) is a Rust port of sqlfluff's linter and formatter.

- **Release.** [v0.44.0](https://github.com/quarylabs/sqruff/releases/tag/v0.44.0), published 2026-10-30, commit `8b5a2fe`. Apache-2.0 ([Cargo.toml L5](https://github.com/quarylabs/sqruff/blob/v0.44.0/Cargo.toml#L5)).
- **Rules.** 78 rule files under [`crates/lib/src/rules`](https://github.com/quarylabs/sqruff/tree/v0.44.0/crates/lib/src/rules), with sqlfluff's codes and names, including `postgres.excessive_locks` ([pg01.rs L31](https://github.com/quarylabs/sqruff/blob/v0.44.0/crates/lib/src/rules/postgres/pg01.rs#L31)) and `postgres.not_valid_foreign_key` ([pg02.rs L31](https://github.com/quarylabs/sqruff/blob/v0.44.0/crates/lib/src/rules/postgres/pg02.rs#L31)). Both run only with `force_enable` and the postgres dialect ([pg01.rs L69](https://github.com/quarylabs/sqruff/blob/v0.44.0/crates/lib/src/rules/postgres/pg01.rs#L69), [pg02.rs L64](https://github.com/quarylabs/sqruff/blob/v0.44.0/crates/lib/src/rules/postgres/pg02.rs#L64)).
- **Dialects.** 27 dialect modules in [`crates/lib-dialects/src`](https://github.com/quarylabs/sqruff/tree/v0.44.0/crates/lib-dialects/src), PostgreSQL, MySQL and SQLite among them.
- **Inline suppression.** `-- noqa`; `disable_noqa` and `disable_noqa_except` are read from the `core` section ([commands_parse.rs L182-L189](https://github.com/quarylabs/sqruff/blob/v0.44.0/crates/cli-lib/src/commands_parse.rs#L182-L189)).
- **Output.** A SARIF formatter exists ([formatters/sarif.rs](https://github.com/quarylabs/sqruff/blob/v0.44.0/crates/cli-lib/src/formatters/sarif.rs)).
- **False positives.** 10 in title, 1 open.
- **Surveyed use.** None of the 28 surveyed repos.

## Postgres Language Server

[supabase-community/postgres-language-server](https://github.com/supabase-community/postgres-language-server) (`pgls`) is a language server and CLI built on the PostgreSQL parser. Its `check` command lints files; it can also load a live schema and run Splinter's database lints.

- **Release.** [0.28.2](https://github.com/supabase-community/postgres-language-server/releases/tag/0.28.2), published 2026-10-14, commit `5c2f5d7`. MIT ([LICENSE](https://github.com/supabase-community/postgres-language-server/blob/0.28.2/LICENSE)).
- **File rules.** 63 rules in five groups: correctness 4, destructive 13, safety 26, style 7, typecheck 13 ([docs/reference/rules.md](https://github.com/supabase-community/postgres-language-server/blob/0.28.2/docs/reference/rules.md)). 38 are in the recommended preset; 37 run "only ... on files inside the configured `migrations.migrationsDir`" ([rules.md L5-L6](https://github.com/supabase-community/postgres-language-server/blob/0.28.2/docs/reference/rules.md#L5-L6)).
- **Rules squawk v2.75.0 does not have.** `banDeleteWithoutWhere`, `banUpdateWithoutWhere`, `banTruncate`, `avoidWideLockWindow` ("Acquiring ACCESS EXCLUSIVE locks on multiple tables widens the lock window"), `runningStatementWhileHoldingAccessExclusive`, `requireSeparateConstraintValidation` ("Validating a constraint in the same transaction it was added as `NOT VALID` defeats the purpose"), `requireIdleInTransactionTimeout`, `multipleAlterTable`, `avoidAddingExclusionConstraint`, `avoidAttachingPartition`, `avoidCreateTrigger`, `preferJsonb`, `creatingEnum`.
- **Typecheck rules need a database.** "Type checking needs a database connection to load the schema. Without one, the `typecheck` rules are skipped. The rules never send your statements to the database." ([type_checking.md L63](https://github.com/supabase-community/postgres-language-server/blob/0.28.2/docs/features/type_checking.md#L63))
- **Database rules.** 23 rules from Splinter, in performance and security groups, run against a live database; some need a Supabase database ([database_rules.md](https://github.com/supabase-community/postgres-language-server/blob/0.28.2/docs/reference/database_rules.md)).
- **Inline suppression.** `-- pgls-ignore banDropColumn: Intentionally dropping deprecated column` ([linting.md L36-L45](https://github.com/supabase-community/postgres-language-server/blob/0.28.2/docs/features/linting.md#L36-L48)). A flag that refuses them was not looked for.
- **False positives.** 8 in title, 0 open.
- **Surveyed use.** None of the 28 surveyed repos.

## eugene

[kaaveland/eugene](https://github.com/kaaveland/eugene) lints PostgreSQL migration scripts (`eugene lint`) and traces them against a temporary server to see the locks they really take (`eugene trace`).

- **Release.** [0.8.5](https://github.com/kaaveland/eugene/releases/tag/0.8.5), published 2026-12-11, commit `bccf8f4`. MIT ([Cargo.toml L17](https://github.com/kaaveland/eugene/blob/0.8.5/Cargo.toml#L17)).
- **Hints.** 15, each with a page and a "Detected by" line under [`eugene/docs/src/hints`](https://github.com/kaaveland/eugene/tree/0.8.5/eugene/docs/src/hints): E1 validating table with a new constraint; E2 validating table with a new `NOT NULL` column; E3 adding a JSON column; E4 running more statements after taking `AccessExclusiveLock`; E5 type change requiring table rewrite; E6 new index on an existing table; E7 new unique constraint; E8 new exclusion constraint; E9 dangerous lock without timeout; E10 rewrote table or index while holding a dangerous lock (`trace` only); E11 adding a `SERIAL` or `GENERATED ... STORED` column (`lint` only); E15 missing index (`trace` only); W12 multiple `ALTER TABLE` where one will do; W13 creating an enum; W14 adding a primary key using an index (all three `lint` only).
- **Inline suppression.** `-- eugene: ignore` and `-- eugene: ignore E2, E3`, and `--ignore` on the command line ([ignores.md L7-L30](https://github.com/kaaveland/eugene/blob/0.8.5/eugene/docs/src/ignores.md#L7-L30)).
- **False positives.** 0 in title.
- **Surveyed use.** None of the 28 surveyed repos.

## Atlas

[ariga/atlas](https://github.com/ariga/atlas) plans and applies schema changes. `atlas migrate lint` analyzes the newest migration files.

- **Release.** [v1.4.0](https://github.com/ariga/atlas/releases/tag/v1.4.0), published 2026-11-17, commit `e933d0b`. The repository is Apache-2.0; the [picks atlas](../picks/data-and-infra.md#2-migrations) records the license terms of the distributed binaries and the Pro tier.
- **Needs a dev database.** `migrate lint` marks `--dev-url` as required ([migrate.go L815](https://github.com/ariga/atlas/blob/v1.4.0/cmd/atlas/internal/cmdapi/migrate.go#L815)) and opens it before reading the directory ([cmdapi.go L751-L755](https://github.com/ariga/atlas/blob/v1.4.0/cmd/atlas/internal/cmdapi/cmdapi.go#L751-L755)). It needs `--latest N` or `--git-base <branch>` ([L762-L763](https://github.com/ariga/atlas/blob/v1.4.0/cmd/atlas/internal/cmdapi/cmdapi.go#L762-L763)). The picks atlas quotes Atlas's features page, "Migration Linting | Pro"; the command is still in the open-source tree.
- **Analyzers in the open-source tree.** Four packages under [`sql/sqlcheck`](https://github.com/ariga/atlas/tree/v1.4.0/sql/sqlcheck), ten codes: `destructive` DS101-DS103 (drop schema, table, column); `incompatible` BC101-BC102 (rename table, column); `condrop` CD101 (drop foreign key); `datadepend` MF101-MF104 (add or modify a unique index, add or modify `NOT NULL`). The PostgreSQL concurrent-index rules PG101-PG103 are documented as Atlas Pro ([picks atlas](../picks/data-and-infra.md#atlas-and-drizzle)). Neither they nor the `non_linear` analyzer that a surveyed repo configures are in this tree.
- **Inline suppression.** An `atlas:nolint` directive, file-wide or per statement, with or without class names ([lint.go L1035-L1055](https://github.com/ariga/atlas/blob/v1.4.0/cmd/atlas/internal/migratelint/lint.go#L1035-L1055)).
- **Directory integrity.** `atlas.sum` holds a checksum per file and a sum of all files; `atlas migrate validate` checks it ([Atlas docs](https://atlasgo.io/concepts/migration-directory-integrity)).
- **Surveyed use.** 1 of 28: openmeterio/openmeter runs `atlas migrate lint --latest 10`, `atlas migrate validate` and a diff check, and errors on `non_linear`, `data_depend` and `incompatible` but not on `destructive` ([repos.md](repos.md)).

## pgTAP

[theory/pgtap](https://github.com/theory/pgtap) is a unit-testing framework that runs inside PostgreSQL; `pg_prove` runs the test files.

- **Release.** [v1.3.4](https://github.com/theory/pgtap/releases/tag/v1.3.4), published 2025-10-04, commit `968eb53`. License "PostgreSQL" ([META.json L10-L12](https://github.com/theory/pgtap/blob/v1.3.4/META.json#L10-L12)).
- **Functions.** 223 function headings (`` ### `name()` ``) in [`doc/pgtap.mmd`](https://github.com/theory/pgtap/blob/v1.3.4/doc/pgtap.mmd). The ones that test what this atlas covers: schema (`has_index()` L3505, `col_type_is()` L4477, `is_indexed()` L5273), privileges and roles (`is_superuser()` L6306, `is_member_of()` L6346, `schema_privs_are()` L7275, `table_privs_are()` L7337), row-level security (`policies_are()` L7881, `policy_roles_are()` L7923, `policy_cmd_is()` L7969), results (`results_eq()` L1202, `throws_ok()` L886) and timing (`performs_ok()` L1067, `performs_within()` L1121).
- **Offline.** No: tests run in a database with the extension installed.
- **Surveyed use.** 3 of 28 run `pg_prove` or `supabase test db` in CI: pgpartman/pg_partman, artifacthub/hub and supabase/dbdev ([repos.md](repos.md)).

## sqlc vet

[sqlc-dev/sqlc](https://github.com/sqlc-dev/sqlc) compiles queries against a schema and generates code. `sqlc vet` runs lint rules on the queries.

- **Release.** [v1.31.1](https://github.com/sqlc-dev/sqlc/releases/tag/v1.31.1), published 2026-04-22, commit `a95e91d`. MIT ([LICENSE](https://github.com/sqlc-dev/sqlc/blob/v1.31.1/LICENSE)). At the snapshot the kit pinned this version and ran `sqlc vet --no-remote`; since 2026-12-24 it pins v1.32.0 and runs `sqlc vet` ([kits/go/README.md](../../kits/go/README.md)).
- **Rules.** None built in except `sqlc/db-prepare`. "Rules are defined in the `sqlc` configuration file. They consist of a name, message, and a Common Expression Language (CEL) expression." ([vet.md L1-L10](https://github.com/sqlc-dev/sqlc/blob/v1.31.1/docs/howto/vet.md#L1-L10))
- **Rules that need a database.** Rules that read `postgresql.explain` or `mysql.explain` need a "database connection configured" ([vet.md L46-L48](https://github.com/sqlc-dev/sqlc/blob/v1.31.1/docs/howto/vet.md#L46-L48)); the docs' examples include `postgresql.explain.plan.node_type == 'Seq Scan'` ([L128-L139](https://github.com/sqlc-dev/sqlc/blob/v1.31.1/docs/howto/vet.md#L128-L139)). `sqlc/db-prepare` "will attempt to prepare each of your queries against the connected database", and "`sqlc` does not apply schema migrations" to it ([L177-L200](https://github.com/sqlc-dev/sqlc/blob/v1.31.1/docs/howto/vet.md#L177-L200)).
- **Inline suppression.** `/* @sqlc-vet-disable sqlc/db-prepare no-pg */`, or no rules to skip all ([vet.md L262-L283](https://github.com/sqlc-dev/sqlc/blob/v1.31.1/docs/howto/vet.md#L262-L283)). No flag refuses it.
- **Network.** `--no-remote` "disable remote execution" ([cmd.go L40](https://github.com/sqlc-dev/sqlc/blob/v1.31.1/internal/cmd/cmd.go#L40)). v1.32.0 (2026-12-23) has no remote execution, and no such flag ([#4417](https://github.com/sqlc-dev/sqlc/pull/4417)).
- **Surveyed use.** coder/coder runs `sqlc vet` against PostgreSQL 17 in CI, and `sqlc verify` in its Makefile ([repos.md](repos.md)).

## drizzle-kit check

`drizzle-kit` is the migration generator of Drizzle ORM. Version 1.0.0-rc.6 lives in [drizzle-team/drizzle-orm](https://github.com/drizzle-team/drizzle-orm) at tag `v1.0.0-rc.6` (commit `f163324`); the `latest` npm tag is still 0.31.11 ([picks atlas](../picks/data-and-infra.md#2-migrations)).

- **What it checks.** For PostgreSQL, `check` reads the migrations folder, runs `checkSnapshots`, and fails when two migrations branch from one parent snapshot with changes that do not commute; it plans a fix for PostgreSQL. With `--schema`, a schema that differs from the stored snapshots adds warnings and the command still succeeds ([schema.ts L608-L635](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/schema.ts#L608-L635); [check.ts L180-L228](https://github.com/drizzle-team/drizzle-orm/blob/v1.0.0-rc.6/drizzle-kit/src/cli/commands/check.ts#L180-L228)). `--ignore-conflicts` applies to the other dialects' `checkHandler`.
- **What it does not check.** Lock safety of the SQL, and what the database has applied: the picks atlas quotes the docs, "does not verify the applied history in your database".
- **Offline.** Yes.
- **Surveyed use.** None of the surveyed repos runs `drizzle-kit check`. Two Drizzle repos check the folder their own way: simstudioai/sim regenerates migrations and fails on a diff, and CapSoftware/Cap fails when the 0.x `_journal.json` changes other than by appending ([repos.md](repos.md)).

## strong_migrations

[ankane/strong_migrations](https://github.com/ankane/strong_migrations) raises on dangerous Active Record migration operations as they run, and prints a safer way.

- **Release.** Tag [v3.0.0](https://github.com/ankane/strong_migrations/tree/v3.0.0) (no GitHub release), commit `6556c57`. MIT ([LICENSE.txt](https://github.com/ankane/strong_migrations/blob/v3.0.0/LICENSE.txt)). "Supports PostgreSQL, MySQL, and MariaDB" ([README L7](https://github.com/ankane/strong_migrations/blob/v3.0.0/README.md#L7)).
- **Checks.** 26 in the README's list: 11 for every database, 11 PostgreSQL-specific, 3 MySQL and MariaDB-specific, 1 best practice ([README L60-L96](https://github.com/ankane/strong_migrations/blob/v3.0.0/README.md#L60-L96)); plus "removing an index non-concurrently", which is opt-in ([L993](https://github.com/ankane/strong_migrations/blob/v3.0.0/README.md#L993)).
- **Timeouts and retries.** `StrongMigrations.lock_timeout = 10.seconds` and `statement_timeout = 1.hour` in the README's example ([L1048-L1049](https://github.com/ankane/strong_migrations/blob/v3.0.0/README.md#L1048-L1049)); `lock_timeout_retries` ([L1126](https://github.com/ankane/strong_migrations/blob/v3.0.0/README.md#L1126)).
- **Down migrations.** "By default, checks are disabled when migrating down." `check_down = true` turns them on ([L1023-L1029](https://github.com/ankane/strong_migrations/blob/v3.0.0/README.md#L1023-L1029)).
- **Suppression.** A `safety_assured { ... }` block in the migration ([migration.rb L29](https://github.com/ankane/strong_migrations/blob/v3.0.0/lib/strong_migrations/migration.rb#L29)).
- **Surveyed use.** 4 of 28: mastodon/mastodon, forem/forem, rubygems/rubygems.org and openstreetmap/openstreetmap-website ([repos.md](repos.md)).

## django-migration-linter

[David-Wobrock/django-migration-linter](https://github.com/David-Wobrock/django-migration-linter) (moved from `3YOURMIND/django-migration-linter`) renders each Django migration with `sqlmigrate` and checks it for backward-incompatible changes.

- **Release.** [v7.0.0](https://github.com/David-Wobrock/django-migration-linter/releases/tag/v7.0.0), published 2026-11-15, commit `ad1f194`. Apache-2.0 ([pyproject.toml L14](https://github.com/David-Wobrock/django-migration-linter/blob/v7.0.0/pyproject.toml#L14)).
- **Codes.** 17 in [docs/incompatibilities.md L30-L46](https://github.com/David-Wobrock/django-migration-linter/blob/v7.0.0/docs/incompatibilities.md#L28-L46): `NOT_NULL`, `DROP_COLUMN`, `DROP_TABLE`, `RENAME_COLUMN`, `RENAME_TABLE`, `ALTER_COLUMN`, `ADD_UNIQUE`, `RUNPYTHON_REVERSIBLE`, `RUNPYTHON_ARGS_NAMING_CONVENTION`, `RUNPYTHON_MODEL_IMPORT`, `RUNPYTHON_MODEL_VARIABLE_NAME`, `RUNSQL_REVERSIBLE`, `SQLMIGRATE_ERROR`, and the PostgreSQL-only `CREATE_INDEX`, `CREATE_INDEX_EXCLUSIVE`, `DROP_INDEX`, `REINDEX`.
- **Suppression.** A `linter.IgnoreMigration()` operation in the migration, or `--ignore-name`, `--ignore-name-contains` and `--exclude-migration-tests` on the command line ([usage.md L32-L38, L76-L84](https://github.com/David-Wobrock/django-migration-linter/blob/v7.0.0/docs/usage.md#L32-L38)).
- **Surveyed use.** 1 of 28: HumanSignal/label-studio runs `lintmigrations --warnings-as-errors` against the pull request's base commit ([repos.md](repos.md)).

## splinter

[supabase/splinter](https://github.com/supabase/splinter) is a set of SQL queries that lint a live PostgreSQL catalog.

- **Release.** [2026.11.0](https://github.com/supabase/splinter/releases/tag/2026.11.0), published 2026-11-17, commit `cc529aa`. PostgreSQL License ([LICENSE](https://github.com/supabase/splinter/blob/2026.11.0/LICENSE)).
- **Lints.** 31 files in [`lints/`](https://github.com/supabase/splinter/tree/2026.11.0/lints), numbered 0001 to 0032 (no 0012). Those that apply to any PostgreSQL database include unindexed foreign keys (0001), no primary key (0004), policy exists but RLS disabled (0007), RLS enabled with no policy (0008), duplicate index (0009), security definer view (0010), function with mutable `search_path` (0011), extension in `public` (0014) and autovacuum disabled (0030). Others read Supabase's `auth`, `anon` and `authenticated` roles and its API schemas.
- **Offline.** No.

## pgspot

[timescale/pgspot](https://github.com/timescale/pgspot) checks extension scripts and other SQL for `search_path` attacks and unsafe object creation.

- **Release.** [0.9.4](https://github.com/timescale/pgspot/releases/tag/0.9.4), published 2026-10-19, commit `ce6d2ef`. PostgreSQL License ([LICENSE](https://github.com/timescale/pgspot/blob/0.9.4/LICENSE)).
- **Codes.** PS001 to PS018 in [REFERENCE.md](https://github.com/timescale/pgspot/blob/0.9.4/REFERENCE.md), among them PS003 "SECURITY DEFINER function without explicit search_path", PS004 "SECURITY DEFINER function with insecure search_path", PS012 "Unsafe table creation" and PS017 "Unqualified object reference".
- **Offline.** Yes, it parses the SQL.

## skeema

[skeema/skeema](https://github.com/skeema/skeema) manages MySQL and MariaDB schemas as `CREATE` files.

- **Release.** [v1.14.2](https://github.com/skeema/skeema/releases/tag/v1.14.2), published 2026-10-29, commit `eddb56e`. Apache-2.0.
- **Checks.** 20 `check_*.go` files in [`internal/linter`](https://github.com/skeema/skeema/tree/v1.14.2/internal/linter), among them `check_pk`, `check_dupe_index`, `check_has_float`, `check_zero_date`, `check_charset`, `check_definer` and `check_reserved_word`. The README says "Apply 20+ configurable linter rules to proactively catch schema design problems and enforce company policies" ([README L20](https://github.com/skeema/skeema/blob/v1.14.2/README.md#L20)).
- **Offline.** No: it runs the `CREATE` statements in a workspace on a MySQL or MariaDB server.

## Other tools surveyed repos or docs name

No rule list; versions from GitHub on 2026-12-15.

| Tool | Version (date) | License | What it is | Source of the mention |
| --- | --- | --- | --- | --- |
| [goose](https://github.com/pressly/goose) | v3.30.2 (2026-11-25) | MIT ([LICENSE](https://github.com/pressly/goose/blob/v3.30.2/LICENSE#L1)); GitHub reports NOASSERTION | Migration runner; one transaction per file unless `-- +goose NO TRANSACTION` | The Go kit's pick; [picks atlas](../picks/data-and-infra.md#2-migrations) |
| [dbmate](https://github.com/amacneil/dbmate) | v2.39.0 (2026-12-09) | MIT | Migration runner; `transaction:false` per file; `--migration-lock` | picks atlas |
| [golang-migrate](https://github.com/golang-migrate/migrate) | v4.20.1 (2026-09-09) | MIT ([LICENSE](https://github.com/golang-migrate/migrate/blob/v4.20.1/LICENSE#L1)); GitHub reports NOASSERTION | Migration runner with `up` and `down` files | coder/coder's `.up.sql`/`.down.sql` layout |
| [Flyway](https://github.com/flyway/flyway) | flyway-13.14.0 (2026-12-10) | Apache-2.0 | Migration runner with checksums and `validate` | DependencyTrack/dependency-track's `.squawk.toml` comment |
| [Liquibase](https://github.com/liquibase/liquibase) | v5.0.5 (2026-12-09) | GitHub reports NOASSERTION | Changelog-based runner | — |
| [pgroll](https://github.com/xataio/pgroll) | v0.16.3 (2026-09-08) | Apache-2.0 | Expand/contract migrations with versioned views; retries on `lock_timeout` with backoff | Xata post in [practitioners.md](practitioners.md) |
| [reshape](https://github.com/fabianlindfors/reshape) | v0.11.2 (2026-09-09) | MIT | Expand/contract migrations for PostgreSQL | — |
| [pg-schema-diff](https://github.com/stripe/pg-schema-diff) | v1.0.10 (2026-12-08) | MIT | Declarative diff that plans online changes and reports hazards | — |
| [libpg_query](https://github.com/pganalyze/libpg_query) | 18.1.0 (2026-09-30) | BSD-3-Clause | The PostgreSQL parser as a C library; base of pg_query-based linters | — |
| [pg_query_go](https://github.com/pganalyze/pg_query_go) | v18.1.0 (tag) | BSD-3-Clause | Go binding of libpg_query; needs cgo | — |
| [wasilibs/go-pgquery](https://github.com/wasilibs/go-pgquery) | no release | MIT | libpg_query compiled to WebAssembly for Go, no cgo | — |
| [plpgsql_check](https://github.com/okbob/plpgsql_check) | v2.12.1 (2026-12-08) | GitHub reports NOASSERTION | Extension that checks PL/pgSQL functions in a live database | — |
| [gh-ost](https://github.com/github/gh-ost) | v1.1.11 (2026-08-17) | MIT | Online schema change for MySQL through the binlog | GitHub availability reports in [incidents.md](incidents.md) |
| [percona-toolkit](https://github.com/percona/percona-toolkit) (`pt-online-schema-change`) | v3.7.2 (tag) | GPL-2.0 | Online schema change for MySQL with triggers | — |
| [tbls](https://github.com/k1LoW/tbls) | v1.97.0 (2026-11-19) | MIT | Schema documentation and lint from a live database | — |
| [sqldef](https://github.com/sqldef/sqldef) | v3.11.31 (2026-11-28) | GitHub reports NOASSERTION | Declarative schema diff for MySQL, PostgreSQL, SQLite, SQL Server | — |

Rails, Django and other frameworks ship their own migration checks inside the repository: GitLab's 45 `Migration/*` RuboCop cops, Sentry's `SafePostgresDatabaseSchemaEditor`, PostHog's `analyze_migration_risk` and Sim's `check-migrations-safety.ts` are described in [repos.md](repos.md).
