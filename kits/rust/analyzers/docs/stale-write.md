# stale-write

Let the database count. Don't write a number that you read before.

**Severity:** 🟠 High · **Stack:** Databases · **Runs:** Outside tests

## Why

Two requests read the same balance of 100. One takes 30 and writes 70, the other takes 50 and writes 50. Eighty were paid out, and only fifty are gone from the account.

## ❌ Bad

```rust
use sqlx::PgPool;

async fn spend(pool: &PgPool, account: i64, amount: i64) -> sqlx::Result<()> {
    let row = sqlx::query!("SELECT balance FROM accounts WHERE id = $1", account)
        .fetch_one(pool)
        .await?;
    sqlx::query!(
        "UPDATE accounts SET balance = $1 WHERE id = $2",
        row.balance - amount,
        account
    )
    .execute(pool)
    .await?;
    Ok(())
}
```

```rust
use tokio_postgres::{Client, Error};

async fn sell(client: &Client, product: i64) -> Result<(), Error> {
    let row = client
        .query_one("SELECT name, stock FROM products WHERE id = $1", &[&product])
        .await?;
    let stock: i64 = row.get("stock");
    let left = stock.saturating_sub(1);
    client
        .execute("UPDATE products SET stock = $1 WHERE id = $2", &[&left, &product])
        .await?;
    Ok(())
}
```

## ✅ Good

```rust
use sqlx::PgPool;

async fn spend(pool: &PgPool, account: i64, amount: i64) -> sqlx::Result<()> {
    sqlx::query!(
        "UPDATE accounts SET balance = balance - $1 WHERE id = $2 AND balance >= $1",
        amount,
        account
    )
    .execute(pool)
    .await?;
    Ok(())
}
```

```rust
use sqlx::PgPool;

async fn sell(pool: &PgPool, product: i64) -> sqlx::Result<()> {
    let mut tx = pool.begin().await?;
    let stock: i64 = sqlx::query_scalar("SELECT stock FROM products WHERE id = $1 FOR UPDATE")
        .bind(product)
        .fetch_one(&mut *tx)
        .await?;
    sqlx::query("UPDATE products SET stock = $1 WHERE id = $2")
        .bind(stock - 1)
        .bind(product)
        .execute(&mut *tx)
        .await?;
    tx.commit().await
}
```

## Details

Reports an `UPDATE` that sets a column to what the same function read from that column with something added or taken away: `balance - amount`, `let left = balance - amount`, `balance -= amount`, `balance.checked_sub(amount)`, `(balance - amount).max(0)`. The values can be those of `.bind(...)`, of a macro, of `&[&left, &id]`, `params![...]` or a tuple, or a part of `format!`.

It passes when the function locks the row (`FOR UPDATE`, `.for_update()`, an advisory lock, a lock of its own) or asks for a stricter isolation level, and when the `WHERE` compares the old value or the row's version, or asks whether this worker still holds the row (`claimed_by`, `lease_token`). A lock in a query on a pool doesn't count: that query is a transaction of its own, and the lock ends with it.

It doesn't see a value that is multiplied, one that another function reads, or one that Diesel or SeaORM writes with their own `.set(...)`.

Tests are left out: `#[test]`, `#[cfg(test)]`, and files in `tests` and `benches`.
