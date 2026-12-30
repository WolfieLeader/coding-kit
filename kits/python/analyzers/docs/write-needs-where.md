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

It reports every table, whatever its name is: `user`, `status` and `site_settings` as much as `users`. One file can't show that a table holds a single row. For the rare one that does, allow the report and give the reason: `# coding-kit: allow[write-needs-where] -- site_settings holds one row`.

A function with `all` in its name passes when it gets nothing but what runs the query: `delete_all(conn)`, and not `delete_all(conn, team)`. `clear_expired_sessions(conn)` is reported: a name with `clear` alone can mean some of the rows.

In SQLAlchemy and SQLModel it reports `delete(User)` and `update(User)` that a query runs without `.where(...)`, `.filter(...)` or `.filter_by(...)`, and `session.query(User).delete()`. A filter that only one branch adds can be left out, and `.where(*filters)` has none when the list stays empty. It passes when every branch adds one, or when the function leaves first: `if not filters: return`.

A part that this file doesn't show, `f"DELETE FROM users {where}"`, passes, because it may hold the `WHERE`. So do `LIMIT`, `ON CONFLICT DO UPDATE`, `MERGE` and the body of a trigger.

What a session of SQLAlchemy gets beside `update(User)` decides which rows it means:

| The call | Verdict |
| --- | --- |
| `session.execute(update(User), [{"id": 1, "name": "a"}])` | ✅ passes: a list finds each row by its key |
| `session.execute(update(User), rows)` | ✅ passes, unless this file shows that `rows` is one dict |
| `session.execute(update(User), {"name": "a"})`, also as `params=` | 🛑 reported: one dict is written to every row |
| `conn.execute(update(User), [{"name": "a"}])`, `update(User.__table__)` | 🛑 reported: a connection, also `session.connection()`, and a table know no key, so each dict is written to every row |

Files of tests are left out, and so are migrations and scripts that set a database up: a folder or a file named `migrations`, `alembic`, `setup`, `bootstrap` or `seed`.
