# A query names the columns it needs

`SELECT *` reads every column from disk and sends it over the network, and next month's `password_hash` with them.

Checked by `require-select-columns` (TypeScript), `unqueryvet` (Go), `select-columns` (Python), `sql-select-star` (Blood) and `select-columns` (Rust).

## Bad: every column

```ts
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { Hono } from "hono";
import { users } from "./schema.ts";

export const routes = (db: NodePgDatabase) =>
  new Hono().get("/users", async (c) => c.json(await db.select().from(users).limit(50))); // bad
```

```go
package store

import (
	"context"
	"database/sql"
)

func list(ctx context.Context, db *sql.DB) (*sql.Rows, error) {
	return db.QueryContext(ctx, "SELECT * FROM users ORDER BY id LIMIT 50") // bad
}
```

```blood
namespace app

pub fn list() -> sql.Query { sql"SELECT * FROM users ORDER BY id LIMIT 50" } // bad
```

```py
from psycopg import Connection, Cursor


def users(conn: Connection) -> Cursor:
    return conn.execute("SELECT * FROM users ORDER BY id LIMIT 50")  # bad
```

```rs
pub fn list() -> sqlx::Query {
    sqlx::query("SELECT * FROM users ORDER BY id LIMIT 50") // bad
}
```

## Bad: every column, returned to callers in other files

```ts
import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { users } from "./schema.ts";

export async function findUser(db: NodePgDatabase, id: string) {
  const [user] = await db.select().from(users).where(eq(users.id, id)); // bad
  return user ?? null;
}
```

```go
package store

import (
	"context"
	"database/sql"
)

func findUser(ctx context.Context, db *sql.DB, id string) *sql.Row {
	return db.QueryRowContext(ctx, "SELECT * FROM users WHERE id = $1", id) // bad
}
```

```blood
namespace app

pub fn find_user(id: i64) -> sql.Query { sql"SELECT * FROM users WHERE id = $id" } // bad
```

```py
from sqlalchemy import RowMapping, text
from sqlalchemy.orm import Session


def find_user(session: Session, user_id: int) -> RowMapping | None:
    query = text("SELECT * FROM users WHERE id = :id")  # bad
    return session.execute(query, {"id": user_id}).mappings().first()
```

```rs
pub struct User {
    pub id: i64,
}

pub async fn find_user(pool: &sqlx::PgPool, id: i64) -> Result<User, sqlx::Error> {
    sqlx::query_as!(User, "SELECT * FROM users WHERE id = $1", id).fetch_one(pool).await // bad
}
```

## Bad: every column of a row that was just written

> **Go differs:** `unqueryvet` reads the list after `SELECT`, and not the one after `RETURNING`.

```ts
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { users } from "./schema.ts";

export const add = (db: NodePgDatabase, name: string) => db.insert(users).values({ name }).returning(); // bad
```

```go
package store

import (
	"context"
	"database/sql"
)

func add(ctx context.Context, db *sql.DB, name string) *sql.Row {
	return db.QueryRowContext(ctx, "INSERT INTO users (name) VALUES ($1) RETURNING *", name) // bad
}
```

```blood
namespace app

pub fn add(name: str) -> sql.Query { sql"INSERT INTO users (name) VALUES ($name) RETURNING *" } // bad
```

```py
from asyncpg import Pool, Record


async def add(pool: Pool, name: str) -> Record:
    return await pool.fetchrow("INSERT INTO users (name) VALUES ($1) RETURNING *", name)  # bad
```

```rs
pub fn add(name: &str) -> sqlx::Query {
    sqlx::query("INSERT INTO users (name) VALUES ($1) RETURNING *").bind(name) // bad
}
```

## Bad: every column of a joined table, after one with a name

> **Go differs:** `unqueryvet` reports `SELECT u.*`, and not a `u.*` that comes after another column.

```ts
import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { users, visits } from "./schema.ts";

export const recent = (db: NodePgDatabase) =>
  db.select({ id: visits.id, user: users }).from(visits).innerJoin(users, eq(users.id, visits.userId)).limit(50); // bad
```

```go
package store

import (
	"context"
	"database/sql"
)

func visits(ctx context.Context, db *sql.DB) (*sql.Rows, error) {
	return db.QueryContext(ctx, "SELECT v.id, u.* FROM visits v JOIN users u ON u.id = v.user_id ORDER BY v.id LIMIT 50") // bad
}
```

```blood
namespace app

pub fn visits() -> sql.Query {
    sql"SELECT v.id, u.* FROM visits v JOIN users u ON u.id = v.user_id ORDER BY v.id LIMIT 50" // bad
}
```

```py
from psycopg import Connection, Cursor


def visits(conn: Connection) -> Cursor:
    return conn.execute("SELECT v.id, u.* FROM visits v JOIN users u ON u.id = v.user_id ORDER BY v.id LIMIT 50")  # bad
```

```rs
pub fn visits() -> sqlx::Query {
    sqlx::query("SELECT v.id, u.* FROM visits v JOIN users u ON u.id = v.user_id ORDER BY v.id LIMIT 50") // bad
}
```

## Good: the columns by name

```ts
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { Hono } from "hono";
import { users } from "./schema.ts";

export const routes = (db: NodePgDatabase) =>
  new Hono().get("/users", async (c) => {
    return c.json(await db.select({ id: users.id, name: users.name }).from(users).limit(50));
  });
```

```go
package store

import (
	"context"
	"database/sql"
)

func list(ctx context.Context, db *sql.DB) (*sql.Rows, error) {
	return db.QueryContext(ctx, "SELECT id, name FROM users ORDER BY id LIMIT 50")
}
```

```blood
namespace app

pub fn list() -> sql.Query { sql"SELECT id, name FROM users ORDER BY id LIMIT 50" }
```

```py
from psycopg import Connection, Cursor


def users(conn: Connection) -> Cursor:
    return conn.execute("SELECT id, name FROM users ORDER BY id LIMIT 50")
```

```rs
pub fn list() -> sqlx::Query {
    sqlx::query("SELECT id, name FROM users ORDER BY id LIMIT 50")
}
```

## Good: a helper that names the columns

```ts
import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { users } from "./schema.ts";

export async function findUser(db: NodePgDatabase, id: string) {
  const [user] = await db.select({ id: users.id, name: users.name }).from(users).where(eq(users.id, id));
  return user ?? null;
}
```

```go
package store

import (
	"context"
	"database/sql"
)

func findUser(ctx context.Context, db *sql.DB, id string) *sql.Row {
	return db.QueryRowContext(ctx, "SELECT id, name FROM users WHERE id = $1", id)
}
```

```blood
namespace app

pub fn find_user(id: i64) -> sql.Query { sql"SELECT id, name FROM users WHERE id = $id" }
```

```py
from sqlalchemy import RowMapping, text
from sqlalchemy.orm import Session


def find_user(session: Session, user_id: int) -> RowMapping | None:
    query = text("SELECT id, name FROM users WHERE id = :id")
    return session.execute(query, {"id": user_id}).mappings().first()
```

```rs
pub struct User {
    pub id: i64,
}

pub async fn find_user(pool: &sqlx::PgPool, id: i64) -> Result<User, sqlx::Error> {
    sqlx::query_as!(User, "SELECT id FROM users WHERE id = $1", id).fetch_one(pool).await
}
```

## Look-alike: a count, which reads no column

```ts
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { users } from "./schema.ts";

export async function count(db: NodePgDatabase) {
  return await db.$count(users);
}
```

```go
package store

import (
	"context"
	"database/sql"
)

func count(ctx context.Context, db *sql.DB) *sql.Row {
	return db.QueryRowContext(ctx, "SELECT count(*) FROM users")
}
```

```blood
namespace app

pub fn count() -> sql.Query { sql"SELECT count(*) FROM users WHERE true" }
```

```py
from psycopg import Connection, Cursor


def count(conn: Connection) -> Cursor:
    return conn.execute("SELECT count(*) FROM users")
```

```rs
pub fn count() -> sqlx::Query {
    sqlx::query("SELECT count(*) FROM users")
}
```

## Look-alike: a question of whether a row is there

> **Go differs:** `unqueryvet` reports the star inside `EXISTS`, where the database reads no column. `EXISTS (SELECT 1 ...)` asks the same and passes.

```ts
import { eq, exists } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { users, visits } from "./schema.ts";

export const visitors = (db: NodePgDatabase) =>
  db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(exists(db.select().from(visits).where(eq(visits.userId, users.id))))
    .limit(50);
```

```go
package store

import (
	"context"
	"database/sql"
)

func visitors(ctx context.Context, db *sql.DB) (*sql.Rows, error) {
	return db.QueryContext(ctx, "SELECT id, name FROM users u WHERE EXISTS (SELECT * FROM visits v WHERE v.user_id = u.id) ORDER BY id LIMIT 50") // reported
}
```

```blood
namespace app

pub fn visitors() -> sql.Query {
    sql"SELECT id, name FROM users u WHERE EXISTS (SELECT * FROM visits v WHERE v.user_id = u.id) ORDER BY id LIMIT 50"
}
```

```py
from psycopg import Connection, Cursor


def visitors(conn: Connection) -> Cursor:
    return conn.execute(
        "SELECT id, name FROM users u WHERE EXISTS (SELECT * FROM visits v WHERE v.user_id = u.id) ORDER BY id LIMIT 50"
    )
```

```rs
pub fn visitors() -> sqlx::Query {
    sqlx::query("SELECT id, name FROM users u WHERE EXISTS (SELECT * FROM visits v WHERE v.user_id = u.id) ORDER BY id LIMIT 50")
}
```
