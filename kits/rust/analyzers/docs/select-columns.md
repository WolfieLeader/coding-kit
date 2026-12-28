# select-columns

Ask the database for the columns you use.

**Severity:** 🟡 Medium · **Stack:** Databases · **Runs:** Outside tests and migrations

## Why

`SELECT *` reads every column from disk and sends it over the network. When someone adds a `password_hash` next month, each of these queries loads it too, and each one that answers a request may send it out.

## ❌ Bad

```rust
use sqlx::PgPool;

async fn users(pool: &PgPool) -> sqlx::Result<Vec<User>> {
    sqlx::query_as("SELECT * FROM users ORDER BY id LIMIT 50")
        .fetch_all(pool)
        .await
}
```

```rust
use sqlx::PgPool;

async fn add(pool: &PgPool, name: &str) -> sqlx::Result<User> {
    sqlx::query_as!(User, "INSERT INTO users (name) VALUES ($1) RETURNING *", name)
        .fetch_one(pool)
        .await
}
```

## ✅ Good

```rust
use sqlx::PgPool;

async fn users(pool: &PgPool) -> sqlx::Result<Vec<User>> {
    sqlx::query_as("SELECT id, name FROM users ORDER BY id LIMIT 50")
        .fetch_all(pool)
        .await
}
```

```rust
use sqlx::PgPool;

async fn visitors(pool: &PgPool) -> sqlx::Result<i64> {
    sqlx::query_scalar(
        "SELECT count(*) FROM users u WHERE EXISTS (SELECT * FROM visits WHERE user_id = u.id)",
    )
    .fetch_one(pool)
    .await
}
```

## Details

Reports `SELECT *`, `SELECT u.*` and `RETURNING *` in the text of a query. A star in a CTE or a subquery counts when the statement around it passes the rows on: `SELECT * FROM (SELECT * FROM users) u` or `SELECT json_agg(u) FROM (SELECT * FROM users) u`. It reads the functions and the macros of `sqlx` (`query`, `query_as!`, `query_scalar!`, `raw_sql`, `QueryBuilder`), `sql_query` of Diesel, `Statement::from_string` of SeaORM, the methods of a driver that run a text (`execute`, `query_one`, `prepare` and the like), and a function whose name says that it runs one, such as `run_query`. It follows a text through a variable, a constant of the file, `format!`, `concat!`, `+`, `push_str` and the branches of an `if` or a `match`. A query that is only named or returned is read when its verb is in capitals, because a sentence can start with "Select" too.

These pass, because they read no column or name their own: `count(*)`, `EXISTS (SELECT * ...)`, `SELECT id FROM (SELECT * ...)`, `LIMIT 0`, `EXPLAIN`, a star over a CTE, a subquery, a function or the database's own tables (`sqlite_master`, `information_schema.tables`), and `CREATE VIEW ... AS SELECT *`. So does a table whose name this file doesn't show, `format!("SELECT * FROM {table}")`: nobody can name its columns there. The value of a parameter is no query.

Tests are left out, `#[test]`, `#[cfg(test)]` and files in `tests` and `benches`, and so are migrations and programs that set a database up: a folder or a file named `migration`, `migrations`, `setup`, `bootstrap` or `seed`.
