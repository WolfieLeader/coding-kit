# stale-write

Let the database count. Don't write a number that you read before.

**Severity:** 🟠 High · **Stack:** Databases · **Runs:** Outside tests

## Why

Two requests read the same balance of 100. One takes 30 and writes 70, the other takes 50 and writes 50. Eighty were paid out, and only fifty are gone from the account.

## ❌ Bad

```python
from asyncpg import Pool


async def spend(pool: Pool, account: int, amount: int) -> None:
    balance = await pool.fetchval("SELECT balance FROM accounts WHERE id = $1", account)
    await pool.execute(
        "UPDATE accounts SET balance = $1 WHERE id = $2", balance - amount, account
    )
```

```python
from psycopg import Connection


def sell(conn: Connection, product: int) -> None:
    row = conn.execute(
        "SELECT name, stock FROM products WHERE id = %s", (product,)
    ).fetchone()
    left = max(0, row["stock"] - 1)
    conn.execute("UPDATE products SET stock = %s WHERE id = %s", (left, product))
```

## ✅ Good

```python
from asyncpg import Pool


async def spend(pool: Pool, account: int, amount: int) -> None:
    query = "UPDATE accounts SET balance = balance - $1 WHERE id = $2 AND balance >= $1"
    await pool.execute(query, amount, account)
```

```python
from psycopg import Connection


def sell(conn: Connection, product: int) -> None:
    with conn.transaction():
        row = conn.execute(
            "SELECT stock FROM products WHERE id = %s FOR UPDATE", (product,)
        ).fetchone()
        conn.execute(
            "UPDATE products SET stock = %s WHERE id = %s", (row["stock"] - 1, product)
        )
```

## Details

Reports an `UPDATE` that sets a column to what the same function read from that column with something added or taken away: `balance - amount`, `left = balance - amount`, `balance -= amount`, `max(0, balance - amount)`. The values can be `$1`, `?`, `%s`, `:balance`, a part of an f-string, or `update(Account).values(balance=...)` of SQLAlchemy.

It passes when the function locks the row (`FOR UPDATE`, `with_for_update()`, an advisory lock, a lock of its own) or asks for a stricter isolation level, and when the `WHERE` compares the old value or the row's version, or asks whether this worker still holds the row (`claimed_by`, `lease_token`). A lock in a query on a pool doesn't count: that query is a transaction of its own, and the lock ends with it.

It doesn't see a value that is multiplied, one that another function reads, or a field that changes on an object of the ORM (`account.balance -= amount`).
