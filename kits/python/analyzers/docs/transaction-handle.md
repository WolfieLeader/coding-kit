# transaction-handle

Inside a transaction, use its handle and not the pool.

**Severity:** 🟠 High · **Stack:** Databases · **Runs:** Outside tests

## Why

A query on the pool runs outside the transaction, so it stays when the rest is rolled back. It also takes a second connection, and under load every request can end up waiting for one.

## ❌ Bad

```python
from sqlalchemy import Engine, text


def pay(engine: Engine, order: int) -> None:
    with engine.begin() as tx:
        tx.execute(text("UPDATE orders SET paid = true WHERE id = :id"), {"id": order})
        engine.connect().execute(
            text("INSERT INTO payments (order_id) VALUES (:id)"), {"id": order}
        )
```

```python
from app.db import pool
from app.payments import add_payment


async def pay(order: int) -> None:
    async with pool.transaction() as tx:
        await tx.execute("UPDATE orders SET paid = true WHERE id = $1", order)
        await add_payment(pool, order)
```

## ✅ Good

```python
from sqlalchemy import Engine, text


def pay(engine: Engine, order: int) -> None:
    with engine.begin() as tx:
        tx.execute(text("UPDATE orders SET paid = true WHERE id = :id"), {"id": order})
        tx.execute(text("INSERT INTO payments (order_id) VALUES (:id)"), {"id": order})
```

```python
from asyncpg import Pool


async def pay(pool: Pool, order: int) -> None:
    async with pool.acquire() as conn, conn.transaction():
        await conn.execute("UPDATE orders SET paid = true WHERE id = $1", order)
        await conn.execute("INSERT INTO payments (order_id) VALUES ($1)", order)
```

## Details

A transaction is the body of a `with` that opens one: `engine.begin()`, `pool.transaction()`, `session.begin()`, a helper of your own such as `in_transaction()` or `with_tx(store)`, or any `with ... as tx`. The body of a function that gets a `tx` and runs queries on it is one too.

In it, the rule reports a query on a handle from outside, another connection from it, and the handle as an argument of a function that doesn't get the transaction too. A handle is what the transaction was opened on, or something that is named or typed as a pool, an engine or a database, also as a field, as the result of `get_pool()` and under another name (`other = pool`).

The connection or the session that the transaction runs on is no outer handle, so `conn` passes in `with conn.transaction():`, and so does `db` in `with db.transaction():`, where the library keeps the transaction itself. What starts a task of its own (`create_task`, `gather`, `add_task`) passes, because a task must not share the connection.

It doesn't follow a transaction that is opened and committed without a `with`, and doesn't read into the functions that are called.
