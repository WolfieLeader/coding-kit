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

Drizzle runs all new migrations in one transaction, and has no way to leave it.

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

A `DELETE` or an `UPDATE` with no `WHERE` changes every row, and no later migration brings the old values back. `TRUNCATE` says so in its name, so it passes.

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
