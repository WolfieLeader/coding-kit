# write-needs-where

Give every `UPDATE` and `DELETE` a `WHERE` that is always there.

**Severity:** 🔴 Critical · **Stack:** Databases · **Runs:** Outside tests and migrations

## Why

Without one, the write changes every row of the table. It looks the same as one that somebody forgot to finish, and so does a filter that only one branch adds.

## ❌ Bad

```python
from psycopg import Connection


def remove(conn: Connection) -> None:
    conn.execute("DELETE FROM sessions")
```

```python
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.models import User


def stop(session: Session) -> None:
    session.execute(update(User).values(active=False))
```

```python
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.models import User


def remove(session: Session, name: str | None) -> None:
    filters = []
    if name is not None:
        filters.append(User.name == name)
    session.execute(delete(User).where(*filters))
```

## ✅ Good

```python
from psycopg import Connection


def remove(conn: Connection, user_id: int) -> None:
    conn.execute("DELETE FROM sessions WHERE user_id = %s", (user_id,))
```

```python
from psycopg import Connection


def reset(conn: Connection) -> None:
    conn.execute("UPDATE users SET seen = false WHERE true")
```

```python
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.models import User


def remove(session: Session, team: int, name: str | None) -> None:
    filters = [User.team == team]
    if name is not None:
        filters.append(User.name == name)
    session.execute(delete(User).where(*filters))
```

## Details

Reports a `DELETE FROM` or an `UPDATE ... SET` with no `WHERE` of its own, also inside a CTE. The `WHERE` of a subquery, of a text or of a comment is none. When a write means every row, `WHERE true` says so.

One row can be all that a table holds, and then a `WHERE` adds nothing. So a table counts when its name is a plural, such as `users` or `order_items`, and `local_site`, `sync_state`, `site_settings` and a name that this file doesn't show pass. SQLAlchemy names a class and no table, so `update(SiteSettings)` is reported. A filter that only one branch adds is reported on every table, because it shows that some rows were meant.

A function with `all` or `clear` in its name passes when it gets nothing but what runs the query: `delete_all(conn)`, and not `delete_all(conn, team)`.

In SQLAlchemy and SQLModel it reports `delete(User)` and `update(User)` that a query runs without `.where(...)`, `.filter(...)` or `.filter_by(...)`, and `session.query(User).delete()`. A filter that only one branch adds can be left out, and `.where(*filters)` has none when the list stays empty. It passes when every branch adds one, or when the function leaves first: `if not filters: return`.

A part that this file doesn't show, `f"DELETE FROM users {where}"`, passes, because it may hold the `WHERE`. So do `session.execute(update(User), rows)`, which finds each row by its key, `LIMIT`, `ON CONFLICT DO UPDATE`, `MERGE` and the body of a trigger.

Files of tests are left out, and so are migrations and scripts that set a database up: a folder or a file named `migrations`, `alembic`, `setup`, `bootstrap` or `seed`.
