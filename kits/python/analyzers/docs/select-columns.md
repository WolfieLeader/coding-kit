# select-columns

Ask the database for the columns you use.

**Severity:** 🟡 Medium · **Stack:** Databases · **Runs:** Outside tests and migrations

## Why

`SELECT *` reads every column from disk and sends it over the network. When someone adds a `password_hash` next month, each of these queries loads it too, and each one that answers a request may send it out.

## ❌ Bad

```python
from asyncpg import Pool, Record


async def list_users(pool: Pool) -> list[Record]:
    return await pool.fetch("SELECT * FROM users ORDER BY id LIMIT 50")
```

```python
from sqlalchemy import text
from sqlalchemy.orm import Session


def add(session: Session, name: str) -> None:
    session.execute(
        text("INSERT INTO users (name) VALUES (:name) RETURNING *"), {"name": name}
    )
```

## ✅ Good

```python
from asyncpg import Pool, Record


async def list_users(pool: Pool) -> list[Record]:
    return await pool.fetch("SELECT id, name FROM users ORDER BY id LIMIT 50")
```

```python
from psycopg import Connection, Cursor


def visitors(conn: Connection) -> Cursor:
    return conn.execute(
        "SELECT id, count(*) FROM users u WHERE EXISTS (SELECT * FROM visits WHERE user_id = u.id) GROUP BY id"
    )
```

## Details

Reports `SELECT *`, `SELECT u.*` and `RETURNING *` in the text of a query. A star in a CTE or a subquery counts when the statement around it passes the rows on: `SELECT * FROM (SELECT * FROM users) u` or `SELECT json_agg(u) FROM (SELECT * FROM users) u`. It reads the first argument of the methods that run a query (`execute`, `fetch`, `fetchrow`, `scalar` and the like) and of a function whose name says that it runs one, such as `run_query`. It follows a text through a variable, a constant of the file, an f-string, a t-string, `+`, `.format()`, `text()` and `sql.SQL()`. A query that is only named or returned is read when its verb is in capitals, because a sentence can start with "Select" too.

These pass, because they read no column or name their own: `count(*)`, `EXISTS (SELECT * ...)`, `SELECT id FROM (SELECT * ...)`, `LIMIT 0`, `EXPLAIN`, a star over a CTE, a subquery, a function or the database's own tables (`sqlite_master`, `information_schema.tables`), and `CREATE VIEW ... AS SELECT *`. So does a table whose name this file doesn't show, `f"SELECT * FROM {table}"` or `f"SELECT {table}.* FROM ({found}) {table}"`: nobody can name its columns there. The value of a parameter is no query. SQLAlchemy's `select(User)` passes too.

Files of tests are left out, and so are migrations and scripts that set a database up: a folder or a file named `migrations`, `alembic`, `setup`, `bootstrap` or `seed`. This rule also leaves out a `backup`, a `dump` and an `export`, which copy a table as it is.
