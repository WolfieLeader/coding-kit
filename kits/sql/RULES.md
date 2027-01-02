# SQL rules

Each check of [`check-migrations.sh`](scripts/check-migrations.sh), and the kit's rule for `sqlc vet`: why it's there, what it reports, and what to write instead. [squawk's rules](#rules-of-other-tools) are at the end.

`go test ./kits/sql/` runs every example. squawk accepts the bad ones, so only this kit catches them.

## squawk-ignore

A comment hides a report from everyone who reads the file later. A rule that is wrong for you goes off in your copy of the script, with the reason.

❌ The index still blocks every write while it builds:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
-- squawk-ignore require-concurrent-index-creation
CREATE INDEX users_email_idx ON users (email);
```

✅ Do what the rule asks:

```sql
-- +goose NO TRANSACTION
-- +goose Up
SET lock_timeout = 0;
SET statement_timeout = 0;
CREATE INDEX CONCURRENTLY users_email_idx ON users (email);
```

## no-down

No test runs the `Down` part, and in production it deletes what was written since `Up`.

❌ A way back that nobody tried:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
ALTER TABLE users ALTER COLUMN plan SET DEFAULT 'free';

-- +goose Down
ALTER TABLE users ALTER COLUMN plan SET DEFAULT 'trial';
```

✅ Undo it with a new migration:

```sql
-- 00001_plan_default.sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
ALTER TABLE users ALTER COLUMN plan SET DEFAULT 'free';
-- 00002_plan_default_again.sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
ALTER TABLE users ALTER COLUMN plan SET DEFAULT 'trial';
```

## transaction

goose runs a file in one transaction. PostgreSQL refuses `CONCURRENTLY` and `VACUUM` there, so the deploy fails.

❌ PostgreSQL stops at the last line:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
CREATE INDEX CONCURRENTLY users_email_idx ON users (email);
```

✅ Give it a file with no transaction. A timeout of 0 lets the build finish, because one that is cut off leaves a broken index:

```sql
-- +goose NO TRANSACTION
-- +goose Up
SET lock_timeout = 0;
SET statement_timeout = 0;
CREATE INDEX CONCURRENTLY users_email_idx ON users (email);
```

## drizzle-transaction

Drizzle runs all new migrations in one transaction, and its migrator has no way to leave it.

❌ PostgreSQL refuses this, and the deploy fails:

```sql
-- 20261201120000_users_email/migration.sql
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
CREATE INDEX CONCURRENTLY users_email_idx ON users (email);
```

✅ Build it the plain way. On a big table this blocks writes, so build the index outside the migrations first:

```sql
-- 20261201120000_users_email/migration.sql
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
CREATE INDEX users_email_idx ON users (email);
```

✅ Or mark the file on its first line, when your migrate job runs such a file itself. Drizzle's own migrator reads no mark ([README](README.md#a-drizzle-migration-outside-a-transaction)):

```sql
-- 20261201120000_users_email/migration.sql
-- coding-kit: no-transaction
SET lock_timeout = 0;
--> statement-breakpoint
SET statement_timeout = 0;
--> statement-breakpoint
CREATE INDEX CONCURRENTLY users_email_idx ON users (email);
```

## no-transaction

With `NO TRANSACTION` nothing rolls back. When the second statement fails, the first one stays, and the next deploy runs it again and fails there.

❌ Two statements:

```sql
-- +goose NO TRANSACTION
-- +goose Up
SET lock_timeout = 0;
SET statement_timeout = 0;
CREATE INDEX CONCURRENTLY users_email_idx ON users (email);
CREATE INDEX CONCURRENTLY users_phone_idx ON users (phone);
```

✅ A file for each:

```sql
-- 00001_users_email.sql
-- +goose NO TRANSACTION
-- +goose Up
SET lock_timeout = 0;
SET statement_timeout = 0;
CREATE INDEX CONCURRENTLY users_email_idx ON users (email);
-- 00002_users_phone.sql
-- +goose NO TRANSACTION
-- +goose Up
SET lock_timeout = 0;
SET statement_timeout = 0;
CREATE INDEX CONCURRENTLY users_phone_idx ON users (phone);
```

## migration-version

goose reads the version from the number in the file's name, and runs nothing when two files have the same one. It happens when two branches each add the next number.

❌ Two files are number 7:

```sql
-- 00007_orders.sql
-- +goose Up
CREATE TABLE orders (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY);
-- 00007_invoices.sql
-- +goose Up
CREATE TABLE invoices (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY);
```

✅ The later one takes the next number:

```sql
-- 00007_orders.sql
-- +goose Up
CREATE TABLE orders (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY);
-- 00008_invoices.sql
-- +goose Up
CREATE TABLE invoices (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY);
```

## table-rewrite

`VACUUM FULL` and `CLUSTER` write the whole table again, and nobody can read or write it until they end.

❌ The table is down for minutes or hours:

```sql
-- +goose NO TRANSACTION
-- +goose Up
SET lock_timeout = '1s';
SET statement_timeout = '5s';
VACUUM FULL events;
```

✅ On PostgreSQL 18, leave it out of the migrations. On 19, write this:

```sql
-- Run the script with PG_VERSION=19.0.
-- +goose NO TRANSACTION
-- +goose Up
SET lock_timeout = 0;
SET statement_timeout = 0;
REPACK (CONCURRENTLY) events;
```

## postgres-19

`REPACK` is new in PostgreSQL 19, so the script takes it only when you say that every database runs 19.

❌ On 18 this is a syntax error:

```sql
-- +goose NO TRANSACTION
-- +goose Up
SET lock_timeout = 0;
SET statement_timeout = 0;
REPACK (CONCURRENTLY) events;
```

✅ Until then, let autovacuum use the space again, and set it to run more often on this table:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
ALTER TABLE events SET (autovacuum_vacuum_scale_factor = 0.02);
```

## set-expression

It changes what the running code reads from the column, before the new code is there. A `STORED` column also locks the table until every row is written again.

❌ Every reader gets the new total at once:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
ALTER TABLE orders ALTER COLUMN total SET EXPRESSION AS (price * quantity - discount);
```

✅ Add a new column, and move the readers to it:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
ALTER TABLE orders ADD COLUMN total_after_discount bigint GENERATED ALWAYS AS (price * quantity - discount) VIRTUAL;
```

## view-security-invoker

A view reads its tables as the person who created it. Row-level security then lets every user see every row.

❌ It shows the orders of all customers to each of them:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
CREATE VIEW open_orders AS
SELECT id, customer_id FROM orders WHERE status = 'open';
```

✅ Read as the user who asks:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
CREATE VIEW open_orders WITH (security_invoker = true) AS
SELECT id, customer_id FROM orders WHERE status = 'open';
```

## all-rows

A `DELETE` or an `UPDATE` with no `WHERE` changes every row, and no later migration brings the old values back. It runs on SQLite too, with `--sqlite`. [`truncate`](#truncate) reports the statement that empties a table.

❌ Meant for the orders with no status, and it reopens the closed ones too:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
UPDATE orders SET status = 'open';
```

✅ Say which rows, and write `WHERE true` when you mean all of them:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
UPDATE orders SET status = 'open' WHERE status IS NULL;
DELETE FROM drafts WHERE true;
```

## definer-search-path

A `SECURITY DEFINER` function has its owner's rights, and looks for tables where its caller says. A caller who makes a table with the same name first gets the function to use theirs.

❌ It reads whichever `sessions` the caller puts first:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
CREATE FUNCTION end_sessions(who bigint) RETURNS void LANGUAGE sql SECURITY DEFINER
AS $$ DELETE FROM sessions WHERE user_id = who $$;
```

✅ Set the `search_path` on the function, and write the schema of every name:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
CREATE FUNCTION end_sessions(who bigint) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$ DELETE FROM shop.sessions WHERE user_id = who $$;
```

## grant-to-public

`PUBLIC` is every role in the database, and every role that somebody adds later.

❌ The role for reports can now read the users too:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
GRANT SELECT ON users TO PUBLIC;
```

✅ Name the role that needs it:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
GRANT SELECT ON users TO app_user;
```

## truncate

`TRUNCATE` asks no row-level security policy, runs no `DELETE` trigger, and locks the table until the migration ends. With `CASCADE`, squawk's `ban-truncate-cascade` reports it. A temporary table that the same file makes passes, as long as it is there: after a `ROLLBACK`, a `DISCARD`, or the `COMMIT` of an `ON COMMIT DROP`, the same name is the real table again. So it is after a `DO` block that may have made one, unless you write `pg_temp.` before the name.

❌ The audit trigger on `drafts` never hears about it:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
TRUNCATE drafts;
```

✅ Delete the rows, and say which:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
DELETE FROM drafts WHERE created_at < '2026-01-01';
```

## role-bypasses-rls

A role with `SUPERUSER` or `BYPASSRLS` sees every row of every table, whatever the policies say, also of the tables you add next year. When `ALTER ROLE` gives it, squawk's `ban-alter-role-options` reports it.

❌ Reports needed one table, and got all of them:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
CREATE ROLE reports LOGIN BYPASSRLS;
```

✅ Let a policy open that table:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
CREATE ROLE reports LOGIN NOBYPASSRLS;
CREATE POLICY reports_read ON orders FOR SELECT TO reports USING (true);
```

## open-rls-policy

A policy with no `TO` is for every role. A row passes when one policy lets it, so `true` in one undoes the conditions of the others.

❌ Every customer can read, change and delete the orders of all of them:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
CREATE POLICY own_orders ON orders USING (true);
```

✅ Write which rows, name the one role that needs them all, or let everyone only read:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
CREATE POLICY own_orders ON orders USING (customer_id = current_setting('app.customer_id')::bigint);
CREATE POLICY every_order ON orders TO billing_job USING (true);
CREATE POLICY every_product ON products FOR SELECT USING (true);
```

## locks-whole-table

`LOCK TABLE` stops every reader and writer until the migration ends. In `SHARE`, `SHARE ROW EXCLUSIVE` or `EXCLUSIVE` mode it stops every writer. `SET LOGGED` and `SET UNLOGGED` stop both, and write the whole table again meanwhile, and so do `SET TABLESPACE`, also on an index, and `SET ACCESS METHOD`. `ADD COLUMN` with a `CHECK` reads every row meanwhile, and an `EXCLUDE` builds its index. The four modes that let others write pass.

A new table has no readers yet. So a `CHECK` on a new column, an `EXCLUDE` and `SET ACCESS METHOD` pass on a table that this migration creates, or another one that `BASE_REF` doesn't have yet. `CREATE TABLE IF NOT EXISTS` doesn't count: the table may be there. Nor does one that a `ROLLBACK` took back. `LOCK TABLE`, `SET LOGGED`, `SET UNLOGGED` and `SET TABLESPACE` fail on a new table too, which needs none of them.

❌ The shop stops while this runs:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
LOCK TABLE orders IN ACCESS EXCLUSIVE MODE;
ALTER TABLE orders ADD COLUMN note text;
```

✅ `ALTER TABLE` takes the lock it needs by itself:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
ALTER TABLE orders ADD COLUMN note text;
```

❌ A column is added in a millisecond, but its `CHECK` reads the whole table:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
ALTER TABLE orders ADD COLUMN discount bigint CHECK (discount >= 0);
```

✅ Add the `CHECK` by itself, `NOT VALID`, and validate it in the next migration, or with Drizzle in [a later deploy](#validate-under-lock):

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
ALTER TABLE orders ADD COLUMN discount bigint;
ALTER TABLE orders ADD CONSTRAINT orders_discount_chk CHECK (discount >= 0) NOT VALID;
```

An `EXCLUDE` has no such form. Put it on a new table, or list it as a [reviewed exception](README.md#reviewed-exceptions) when the table is small.

## validate-under-lock

`VALIDATE CONSTRAINT` reads the whole table, and lets others read and write it meanwhile. But a transaction keeps every lock until it ends. After an `ALTER TABLE` in the same transaction, on this table or another one, everybody who needs that other table waits for the scan. `CREATE INDEX`, `REINDEX`, `CREATE OR REPLACE VIEW`, `ATTACH PARTITION`, a new trigger or policy, and a new foreign key to the table take such a lock too.

**Drizzle runs every pending migration in one transaction,** so two migrations that ship together are one. `NOT VALID` in the first and `VALIDATE CONSTRAINT` in the second then stop the table as one statement would. The check reads all that `BASE_REF` doesn't have yet as one transaction, and reports the second. Ship it in a later deploy.

goose runs each file in a transaction of its own, so there only the file itself counts. squawk's `constraint-missing-not-valid` reports one file that adds a constraint and validates it. A file with a statement that no transaction takes, such as `CREATE INDEX CONCURRENTLY`, fails `transaction` or `drizzle-transaction` instead.

❌ Nobody can read `users` until all of `orders` is checked:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
ALTER TABLE users ADD COLUMN note text;
ALTER TABLE orders VALIDATE CONSTRAINT orders_account_fk;
```

✅ Validate first, while the transaction holds no lock that others wait for:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
ALTER TABLE orders VALIDATE CONSTRAINT orders_account_fk;
ALTER TABLE users ADD COLUMN note text;
```

## unread-sql

These checks read the SQL in the file. They cannot read SQL that a `DO` block puts together or hides in `U&''` escapes, a quoted `DO` body with an `E''` string in it, a `DO` block in another language than PL/pgSQL, a rule that changes other statements, or who may see the rows of a materialized view, which has no row-level security.

❌ The policy is gone, and no check saw it:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
DO $$
BEGIN
    EXECUTE 'DROP POLICY own_orders ON orders';
END
$$;
```

✅ Write the statement out, so that each check reads it:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'reports') THEN
        CREATE ROLE reports NOLOGIN;
    END IF;
END
$$;
```

❌ Everyone who may read this sees the orders of every customer:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
CREATE MATERIALIZED VIEW order_totals AS
SELECT customer_id, sum(total) AS total FROM orders GROUP BY customer_id;
```

✅ A view asks the policies of the user who reads it:

```sql
-- +goose Up
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';
CREATE VIEW order_totals WITH (security_invoker = true) AS
SELECT customer_id, sum(total) AS total FROM orders GROUP BY customer_id;
```

## sqlite-drop-table

With `--sqlite`, for SQLite and D1. The table's rows are gone, and the last release may still read them. A rebuild passes: SQLite can't change most of a table in place, so its docs give [12 steps](https://sqlite.org/lang_altertable.html#otheralter) that copy the rows first.

❌ The rows go with it:

```sql
DROP TABLE drafts;
```

❌ The new table takes the old one's name, and none of its rows:

```sql
CREATE TABLE new_orders (id INTEGER PRIMARY KEY, total INTEGER NOT NULL);
DROP TABLE orders;
ALTER TABLE new_orders RENAME TO orders;
```

❌ Each row that refers to this table with `ON DELETE CASCADE` goes too, and `ON DELETE SET NULL` clears its reference. [`defer_foreign_keys`](https://sqlite.org/pragma.html#pragma_defer_foreign_keys) delays the check of a foreign key, not what it does, and `PRAGMA foreign_key_check` then finds nothing wrong:

```sql
PRAGMA defer_foreign_keys = ON;
CREATE TABLE new_orders (id INTEGER PRIMARY KEY, total INTEGER NOT NULL);
INSERT INTO new_orders (id, total) SELECT id, total FROM orders;
DROP TABLE orders;
ALTER TABLE new_orders RENAME TO orders;
```

✅ Copy the rows before the old table goes, all in one migration:

```sql
CREATE TABLE new_orders (id INTEGER PRIMARY KEY, total INTEGER NOT NULL);
INSERT INTO new_orders (id, total) SELECT id, total FROM orders;
DROP TABLE orders;
ALTER TABLE new_orders RENAME TO orders;
```

✅ On SQLite, when other tables refer to it, turn foreign keys off before the transaction. Inside one, the `PRAGMA` does [nothing](https://sqlite.org/pragma.html#pragma_foreign_keys):

```sql
PRAGMA foreign_keys = OFF;
BEGIN;
CREATE TABLE new_orders (id INTEGER PRIMARY KEY, total INTEGER NOT NULL);
INSERT INTO new_orders (id, total) SELECT id, total FROM orders;
DROP TABLE orders;
ALTER TABLE new_orders RENAME TO orders;
COMMIT;
PRAGMA foreign_keys = ON;
```

✅ On D1, where they stay on, rebuild the tables that refer to it — and the tables that refer to those, and so on — in the same migration, dropping the outermost first (two tables that refer to each other need `PRAGMA defer_foreign_keys = ON` on D1 and belong in the [reviewed exceptions](README.md#reviewed-exceptions)):

```sql
CREATE TABLE new_orders (id INTEGER PRIMARY KEY, total INTEGER NOT NULL);
INSERT INTO new_orders (id, total) SELECT id, total FROM orders;
CREATE TABLE new_items (id INTEGER PRIMARY KEY, order_id INTEGER REFERENCES new_orders (id) ON DELETE CASCADE);
INSERT INTO new_items (id, order_id) SELECT id, order_id FROM items;
DROP TABLE items;
DROP TABLE orders;
ALTER TABLE new_orders RENAME TO orders;
ALTER TABLE new_items RENAME TO items;
```

## sqlite-drop-column

With `--sqlite`, for SQLite and D1. The values are gone, and the last release still asks for the column until the deploy ends. SQLite reads `DROP note` as `DROP COLUMN note`.

❌ Every query that names the column fails:

```sql
ALTER TABLE orders DROP COLUMN note;
```

✅ Release the code that no longer reads it first. Then drop it, with a [reviewed exception](README.md#reviewed-exceptions). Until then:

```sql
ALTER TABLE orders ADD COLUMN comment TEXT;
UPDATE orders SET comment = note WHERE note IS NOT NULL;
```

## write-needs-where

An `UPDATE` or a `DELETE` with no `WHERE` changes every row. `sqlc vet` runs this rule, from the kit's [sqlc.yaml](templates/sqlc.yaml).

❌ It turns off every user:

```sql
-- name: DeactivateUser :exec
UPDATE users SET active = false;
```

✅ Say which rows, and write `WHERE true` when you mean all of them:

```sql
-- name: DeactivateUser :exec
UPDATE users SET active = false WHERE id = $1;

-- name: DeactivateEveryone :exec
UPDATE users SET active = false WHERE true;
```

## Rules of other tools

| Tool | On or off, and why | What each rule means |
| --- | --- | --- |
| squawk | [squawk.yaml](squawk.yaml) | `https://squawkhq.com/docs/ban-drop-column` |
