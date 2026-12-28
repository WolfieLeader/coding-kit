# pooled-session

Leave no setting, lock or `LISTEN` behind on a connection of the pool.

**Severity:** 🟠 High · **Stack:** Databases · **Runs:** Outside tests and migrations

## Why

In PostgreSQL, a `SET` without `LOCAL` stays on the connection until it closes. A pool hands that connection to the next request, which then reads the rows of the tenant before it. And `pg_advisory_unlock` on a pool runs on any connection, so the lock stays taken on another one.

## ❌ Bad

```rust
use sqlx::PgPool;

async fn set_tenant(pool: &PgPool, tenant: &str) -> sqlx::Result<()> {
    sqlx::query("SELECT set_config('app.tenant', $1, false)")
        .bind(tenant)
        .execute(pool)
        .await?;
    Ok(())
}
```

```rust
use sqlx::PgPool;

async fn lock(pool: &PgPool, job: i64) -> sqlx::Result<()> {
    let mut conn = pool.acquire().await?;
    sqlx::query("SELECT pg_advisory_lock($1)")
        .bind(job)
        .execute(&mut *conn)
        .await?;
    Ok(())
}
```

## ✅ Good

`true` ends the setting with the transaction, and so does `SET LOCAL`:

```rust
use sqlx::{Postgres, Transaction};

async fn set_tenant(tx: &mut Transaction<'_, Postgres>, tenant: &str) -> sqlx::Result<()> {
    sqlx::query("SELECT set_config('app.tenant', $1, true)")
        .bind(tenant)
        .execute(&mut **tx)
        .await?;
    Ok(())
}
```

```rust
use sqlx::{Postgres, Transaction};

async fn lock(tx: &mut Transaction<'_, Postgres>, job: i64) -> sqlx::Result<()> {
    sqlx::query("SELECT pg_advisory_xact_lock($1)")
        .bind(job)
        .execute(&mut **tx)
        .await?;
    Ok(())
}
```

## Details

| In the query | Verdict |
| --- | --- |
| `SET name = ...`, `SET ROLE`, `SET SESSION ...` | 🛑 reported |
| `set_config(..., false)` | 🛑 reported |
| `pg_advisory_lock`, `pg_try_advisory_lock`, `pg_advisory_unlock` and their `_shared` and `_all` | 🛑 reported |
| `LISTEN`, `UNLISTEN`, `DISCARD`, `PREPARE`, `DEALLOCATE` | 🛑 reported: only the connection that ran it is meant |
| `CREATE TEMP TABLE` without `ON COMMIT DROP` | 🛑 reported: it is still there for the next one, whose `CREATE` then fails |
| `SET LOCAL`, `SET TRANSACTION`, `SET CONSTRAINTS`, `set_config(..., true)`, `pg_advisory_xact_lock`, `ON COMMIT DROP` | ✅ passes: it ends with the transaction |
| `SET GLOBAL` of MySQL, `RESET`, `NOTIFY` | ✅ passes |

**Where it runs:** on something that is named, typed or made as a pool, a database or a transaction. A connection from `pool.acquire()` or `pool.get()` counts too, because it goes back as it is dropped. It passes when the function takes the setting or the lock back (`RESET`, `DISCARD`, `pg_advisory_unlock`), closes or detaches the connection, or only listens, prepares a statement or makes a temporary table on it.

**A connection of your own passes,** as in `after_connect`, which configures each new one. So does a file that names DuckDB, where most settings are those of the whole database.

The value of a parameter is no query. Tests are left out, `#[test]`, `#[cfg(test)]` and files in `tests` and `benches`, and so are migrations and programs that set a database up: a folder or a file named `migration`, `migrations`, `setup`, `bootstrap` or `seed`.
