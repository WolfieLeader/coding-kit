# query-in-loop

Batch queries instead of running a database query on every iteration of a loop.

**Severity:** 🟠 High · **Stack:** Queries and transactions · **Runs:** Outside tests and migrations

## Why

Executing a SQL query on every item of a `for` loop turns one request into N+1 round trips to the database, multiplying latency and exhausting pool connections under load.

## ❌ Bad

```rust
use sqlx::PgPool;

async fn load_names(pool: &PgPool, ids: &[i64]) -> sqlx::Result<Vec<String>> {
    let mut names = Vec::new();
    for id in ids {
        let name: String = sqlx::query_scalar("SELECT name FROM users WHERE id = $1")
            .bind(id)
            .fetch_one(pool)
            .await?;
        names.push(name);
    }
    Ok(names)
}
```

```rust
use sqlx::PgPool;

async fn mark_seen(pool: &PgPool, ids: &[i64]) -> sqlx::Result<()> {
    for id in ids {
        sqlx::query!("UPDATE messages SET seen = true WHERE id = $1", id)
            .execute(pool)
            .await?;
    }
    Ok(())
}
```

## ✅ Good

```rust
use sqlx::PgPool;

async fn load_names(pool: &PgPool, ids: &[i64]) -> sqlx::Result<Vec<String>> {
    sqlx::query_scalar("SELECT name FROM users WHERE id = ANY($1)")
        .bind(ids)
        .fetch_all(pool)
        .await
}
```

```rust
use sqlx::PgPool;

async fn load_chunked(pool: &PgPool, ids: &[i64]) -> sqlx::Result<Vec<String>> {
    let mut names = Vec::new();
    for chunk in ids.chunks(500) {
        let rows: Vec<String> = sqlx::query_scalar("SELECT name FROM users WHERE id = ANY($1)")
            .bind(chunk)
            .fetch_all(pool)
            .await?;
        names.extend(rows);
    }
    Ok(names)
}
```

```rust
use sqlx::PgPool;

async fn mark_default_states(pool: &PgPool) -> sqlx::Result<()> {
    for state in ["open", "pending"] {
        sqlx::query("UPDATE jobs SET seen = true WHERE state = $1")
            .bind(state)
            .execute(pool)
            .await?;
    }
    Ok(())
}
```

## Details

Reports `sqlx::query`, `sqlx::query_as`, `sqlx::query_scalar`, `query!`, `query_as!`, `query_scalar!`, and database `.execute` / `.fetch_*` calls executed inside a `for` loop when the query binds or uses the loop variable (directly or via a local derived from it).

Allowed patterns that are not unbounded N+1 queries:

- **Chunked / batched iteration:** loops over `.chunks(...)`, `.chunks_exact(...)`, `.rchunks(...)`, `.array_chunks(...)`, or variables named `chunk`/`batch`.
- **Fixed tiny literal collections:** `for` loops over a literal array/slice of at most 4 elements (or a tiny literal range `0..4`).
- **Loop-independent and event/pagination loops:** `while` and `loop` constructs (such as job pollers, channel workers, keyset pagination, and batched `DELETE ... LIMIT N` drains) and `for _ in ...` loops whose query does not depend on the loop variable.
- **Transactions with a batching comment:** loops writing through a transaction (`tx`) with a nearby comment explaining batching or bulk writes.
- **Retry loops:** loops whose `Ok(...)` branch returns or breaks out of the loop.
- **SQLite:** a file whose code has a pool or a connection of SQLite (`SqlitePool`, `SqliteConnection`, `Pool<Sqlite>`, `rusqlite::Connection`), and names no type of Postgres, MySQL or `sqlx::Any`. A comment or a text doesn't count. SQLite runs in the program itself, so a query makes no round trip.
- **Tests and migrations:** test functions and migration/seed files are skipped.
