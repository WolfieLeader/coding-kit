# pooled-session

Leave no setting, lock or `LISTEN` behind on a connection of the pool.

**Severity:** 🟠 High · **Stack:** Databases · **Runs:** Outside tests and migrations

## Why

In PostgreSQL, a `SET` without `LOCAL` stays on the connection until it closes. A pool hands that connection to the next request, which then reads the rows of the tenant before it. And `pg_advisory_unlock` on a pool runs on any connection, so the lock stays taken on another one.

## ❌ Bad

```python
from sqlalchemy import text
from sqlalchemy.orm import Session


def set_tenant(session: Session, tenant: str) -> None:
    session.execute(
        text("SELECT set_config('app.tenant', :tenant, false)"), {"tenant": tenant}
    )
```

```python
from psycopg_pool import ConnectionPool


def lock(pool: ConnectionPool, job: int) -> None:
    with pool.connection() as conn:
        conn.execute("SELECT pg_advisory_lock(%s)", (job,))
```

## ✅ Good

`true` ends the setting with the transaction, and so does `SET LOCAL`:

```python
from sqlalchemy import text
from sqlalchemy.orm import Session


def set_tenant(session: Session, tenant: str) -> None:
    session.execute(
        text("SELECT set_config('app.tenant', :tenant, true)"), {"tenant": tenant}
    )
```

```python
from psycopg_pool import ConnectionPool


def lock(pool: ConnectionPool, job: int) -> None:
    with pool.connection() as conn:
        conn.execute("SELECT pg_advisory_xact_lock(%s)", (job,))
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

**Where it runs:** on something that is named, typed or made as a pool, an engine, a database, a session or a transaction. On a pool, a database or a session a later `RESET` or `pg_advisory_unlock` mends nothing, because it can run on another connection.

| One connection for the whole block | A setting | A lock |
| --- | --- | --- |
| `pool.connection()` of `psycopg_pool`, which goes back as the code leaves it | 🛑 reported, unless the function runs `RESET` or `DISCARD`, or always rolls back and never commits | 🛑 reported, unless the function runs `pg_advisory_unlock` |
| `engine.connect()` of SQLAlchemy and `pool.getconn()` of psycopg, which are rolled back when they go back | ✅ passes, unless the function commits, opens a `begin()` or runs in autocommit | 🛑 reported, unless the function unlocks it: a rollback keeps a lock |
| `pool.acquire()` of asyncpg, which runs `pg_advisory_unlock_all()` and `RESET ALL` | ✅ passes | ✅ passes |

On each of these, `LISTEN`, a prepared statement and a temporary table pass.

**A connection of your own passes,** as in a callback that configures each new one. So does a file that imports DuckDB, where most settings are those of the whole database.

The value of a parameter is no query. Files of tests are left out, and so are migrations and scripts that set a database up: a folder or a file named `migrations`, `alembic`, `setup`, `bootstrap` or `seed`.
