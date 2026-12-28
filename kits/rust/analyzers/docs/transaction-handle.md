# transaction-handle

Inside a transaction, use its handle and not the pool.

**Severity:** 🟠 High · **Stack:** Databases · **Runs:** Outside tests

## Why

A query on the pool runs outside the transaction, so it stays when the rest is rolled back. It also takes a second connection, and under load every request can end up waiting for one.

## ❌ Bad

```rust
use sqlx::PgPool;

async fn pay(pool: &PgPool, order: i64) -> sqlx::Result<()> {
    let mut tx = pool.begin().await?;
    sqlx::query!("UPDATE orders SET paid = true WHERE id = $1", order)
        .execute(&mut *tx)
        .await?;
    sqlx::query!("INSERT INTO payments (order_id) VALUES ($1)", order)
        .execute(pool)
        .await?;
    tx.commit().await
}
```

```rust
use sea_orm::{DatabaseConnection, DbErr, TransactionTrait};

async fn pay(db: &DatabaseConnection, order: i64) -> Result<(), DbErr> {
    let txn = db.begin().await?;
    mark_paid(&txn, order).await?;
    add_payment(db, order).await?;
    txn.commit().await
}
```

## ✅ Good

```rust
use sqlx::PgPool;

async fn pay(pool: &PgPool, order: i64) -> sqlx::Result<()> {
    let mut tx = pool.begin().await?;
    sqlx::query!("UPDATE orders SET paid = true WHERE id = $1", order)
        .execute(&mut *tx)
        .await?;
    sqlx::query!("INSERT INTO payments (order_id) VALUES ($1)", order)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    tell_shop(pool, order).await
}
```

```rust
use diesel::prelude::*;

fn pay(conn: &mut PgConnection, order: i64) -> QueryResult<()> {
    conn.transaction(|conn| {
        mark_paid(conn, order)?;
        add_payment(conn, order)
    })
}
```

## Details

A transaction starts with `let mut tx = pool.begin().await?`, or with a helper of your own such as `begin_tx(&store)` or `self.in_tx()`. It ends with `tx.commit()`, `tx.rollback()`, a call that takes `tx` itself (`drop(tx)`, `finish(tx)`), or the block that it stands in. After a branch that rolls back and returns, it goes on. The closure of `db.transaction(|tx| ...)` is one too, and so is the body of a function that gets a `&mut Transaction<'_, _>` and runs queries on it.

In it, the rule reports a query on a handle from outside, another connection or transaction from it, and the handle as an argument of a function that doesn't get the transaction too. A handle is what the transaction was opened on, or something that is named or typed as a pool or a database, also as a field and under another name (`let other = pool.clone();`).

The connection that the transaction runs on is no outer handle, so `conn` passes after `conn.begin()`. An `impl PgExecutor` passes too, because it can be the transaction. What starts a task of its own (`tokio::spawn`, `join!`) passes, because two tasks can't share the connection. The rule doesn't read into the functions that are called.

Tests are left out: `#[test]`, `#[cfg(test)]`, and files in `tests` and `benches`.
