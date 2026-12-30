# A write says which rows

An `UPDATE` or a `DELETE` with no `WHERE` changes every row, and it looks the same as one that somebody forgot to finish.

Checked by `drizzle-write-needs-where` (TypeScript), nothing yet (Go), `write-needs-where` (Python), `sql-all-rows` (Blood) and `write-needs-where` (Rust).

## Bad: a delete of every row

```ts
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { users } from "./schema.ts";

export async function remove(db: NodePgDatabase) {
  await db.delete(users); // bad
}
```

```go
package store

import (
	"context"
	"database/sql"
	"fmt"
)

func remove(ctx context.Context, db *sql.DB) error {
	if _, err := db.ExecContext(ctx, "DELETE FROM users"); err != nil { // bad
		return fmt.Errorf("remove: %w", err)
	}
	return nil
}
```

```blood
namespace app

pub fn remove() -> i64 needs { sql.Db } fails { sql.Error } {
    sql"DELETE FROM users".exec()? // bad
}
```

```py
from psycopg import Connection


def remove(conn: Connection) -> None:
    conn.execute("DELETE FROM users")  # bad
```

```rs
pub fn remove() -> sqlx::Query {
    sqlx::query("DELETE FROM users") // bad
}
```

## Bad: an update of every row

```ts
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { users } from "./schema.ts";

export async function stop(db: NodePgDatabase) {
  await db.update(users).set({ active: false }); // bad
}
```

```go
package store

import (
	"context"
	"database/sql"
	"fmt"
)

func stop(ctx context.Context, db *sql.DB) error {
	if _, err := db.ExecContext(ctx, "UPDATE users SET active = false"); err != nil { // bad
		return fmt.Errorf("stop: %w", err)
	}
	return nil
}
```

```blood
namespace app

pub fn stop() -> i64 needs { sql.Db } fails { sql.Error } {
    sql"UPDATE users SET active = false".exec()? // bad
}
```

```py
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.models import User


def stop(session: Session) -> None:
    session.execute(update(User).values(active=False))  # bad
```

```rs
pub async fn stop(pool: &sqlx::PgPool, active: bool) -> Result<(), sqlx::Error> {
    sqlx::query!("UPDATE users SET active = $1", active).execute(pool).await?; // bad
    Ok(())
}
```

## Bad: a filter that can be left out

```ts
import type { SQL } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { users } from "./schema.ts";

export async function remove(db: NodePgDatabase, filter?: SQL) {
  await db.delete(users).where(filter); // bad
}
```

> **No Go case:** the filter is text, and an empty one is the delete of every row above.

```blood
namespace app

pub fn remove(name: Option<str>) -> i64 needs { sql.Db } fails { sql.Error } {
    let filter = sql.where_all([sql.opt(name, |n: str| sql"name = $n")])
    sql"DELETE FROM users $filter".exec()? // bad
}
```

```py
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.models import User


def remove(session: Session, name: str | None) -> None:
    statement = delete(User)  # bad
    if name is not None:
        statement = statement.where(User.name == name)
    session.execute(statement)
```

```rs
pub async fn remove(pool: &sqlx::PgPool, name: Option<&str>) -> Result<(), sqlx::Error> {
    let mut statement = sqlx::QueryBuilder::new("DELETE FROM users"); // bad
    if let Some(name) = name {
        statement.push(" WHERE name = ").push_bind(name);
    }
    statement.build().execute(pool).await?;
    Ok(())
}
```

## Bad: a list of filters that can stay empty

```ts
import { and, eq, type SQL } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { users } from "./schema.ts";

export async function remove(db: NodePgDatabase, name?: string) {
  const filters: SQL[] = [];
  if (name !== undefined) filters.push(eq(users.name, name));
  await db.delete(users).where(and(...filters)); // bad
}
```

> **No Go case:** the filter is text, and an empty one is the delete of every row above.

```blood
namespace app

pub fn remove(wanted: Option<str>) -> i64 needs { sql.Db } fails { sql.Error } {
    let filters: Vec<sql.Query> = []
    if wanted is .Some(name) { filters.push(sql"name = $name") }
    sql"DELETE FROM users ${sql.where_all(filters)}".exec()? // bad
}
```

```py
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.models import User


def remove(session: Session, name: str | None) -> None:
    filters = []
    if name is not None:
        filters.append(User.name == name)
    session.execute(delete(User).where(*filters))  # bad
```

```rs
use sea_orm::{Condition, DatabaseConnection, DbErr, EntityTrait};

pub struct User;
impl EntityTrait for User {}

pub async fn remove(db: &DatabaseConnection, name: Option<&str>) -> Result<(), DbErr> {
    let mut filters = Condition::all();
    if let Some(name) = name {
        filters = filters.add(name.to_owned());
    }
    User::delete_many().filter(filters).exec(db).await?; // bad
    Ok(())
}
```

## Bad: a delete before an insert with no WHERE

```ts
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { users } from "./schema.ts";

export async function saveUser(db: NodePgDatabase, id: string, name: string) {
  await db.delete(users); // bad
  await db.insert(users).values({ id, name });
}
```

```go
package store

import (
	"context"
	"database/sql"
	"fmt"
)

func saveUser(ctx context.Context, db *sql.DB, id int64) error {
	if _, err := db.ExecContext(ctx, "DELETE FROM users"); err != nil { // bad
		return fmt.Errorf("delete: %w", err)
	}
	if _, err := db.ExecContext(ctx, "INSERT INTO users (id) VALUES ($1)", id); err != nil {
		return fmt.Errorf("insert: %w", err)
	}
	return nil
}
```

```blood
namespace app

pub fn save_user(id: i64) -> i64 needs { sql.Db } fails { sql.Error } {
    sql"DELETE FROM users".exec()? // bad
    sql"INSERT INTO users (id) VALUES ($id)".exec()?
}
```

```py
from psycopg import Connection


def save_user(conn: Connection, user_id: int) -> None:
    conn.execute("DELETE FROM users")  # bad
    conn.execute("INSERT INTO users (id) VALUES (%s)", (user_id,))
```

```rs
pub async fn save_user(pool: &sqlx::PgPool, id: i64) -> Result<(), sqlx::Error> {
    sqlx::query("DELETE FROM users").execute(pool).await?; // bad
    sqlx::query("INSERT INTO users (id) VALUES ($1)").bind(id).execute(pool).await?;
    Ok(())
}
```

## Good: one row

```ts
import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { users } from "./schema.ts";

export async function remove(db: NodePgDatabase, id: string) {
  await db.delete(users).where(eq(users.id, id));
}
```

```go
package store

import (
	"context"
	"database/sql"
	"fmt"
)

func remove(ctx context.Context, db *sql.DB, id int64) error {
	if _, err := db.ExecContext(ctx, "DELETE FROM users WHERE id = $1", id); err != nil {
		return fmt.Errorf("remove: %w", err)
	}
	return nil
}
```

```blood
namespace app

pub fn remove(id: i64) -> i64 needs { sql.Db } fails { sql.Error } {
    sql"DELETE FROM users WHERE id = $id".exec()?
}
```

```py
from psycopg import Connection


def remove(conn: Connection, user_id: int) -> None:
    conn.execute("DELETE FROM users WHERE id = %s", (user_id,))
```

```rs
pub fn remove(id: i64) -> sqlx::Query {
    sqlx::query("DELETE FROM users WHERE id = $1").bind(id)
}
```

## Look-alike: a list that always has one filter

```ts
import { and, eq, type SQL } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { users } from "./schema.ts";

export async function remove(db: NodePgDatabase, team: string, name?: string) {
  const filters: SQL[] = [eq(users.team, team)];
  if (name !== undefined) filters.push(eq(users.name, name));
  await db.delete(users).where(and(...filters));
}
```

> **No Go case:** the filter is text, and an empty one is the delete of every row above.

```blood
namespace app

pub fn remove(team: i64, wanted: Option<str>) -> i64 needs { sql.Db } fails { sql.Error } {
    let filters: Vec<sql.Query> = [sql"team = $team"]
    if wanted is .Some(name) { filters.push(sql"name = $name") }
    sql"DELETE FROM users ${sql.where_all(filters)}".exec()?
}
```

```py
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.models import User


def remove(session: Session, team: int, name: str | None) -> None:
    filters = [User.team == team]
    if name is not None:
        filters.append(User.name == name)
    session.execute(delete(User).where(*filters))
```

```rs
use sea_orm::{Condition, DatabaseConnection, DbErr, EntityTrait};

pub struct User;
impl EntityTrait for User {}

pub async fn remove(db: &DatabaseConnection, team: i64, name: Option<&str>) -> Result<(), DbErr> {
    let mut filters = Condition::all().add(team);
    if let Some(name) = name {
        filters = filters.add(name.to_owned());
    }
    User::delete_many().filter(filters).exec(db).await?;
    Ok(())
}
```

## Look-alike: every row, and it says so

```ts
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { users } from "./schema.ts";

export async function reset(db: NodePgDatabase) {
  await db.update(users).set({ seen: false }).where(sql`true`);
}
```

```go
package store

import (
	"context"
	"database/sql"
	"fmt"
)

func reset(ctx context.Context, db *sql.DB) error {
	if _, err := db.ExecContext(ctx, "UPDATE users SET seen = false WHERE true"); err != nil {
		return fmt.Errorf("reset: %w", err)
	}
	return nil
}
```

```blood
namespace app

pub fn reset() -> i64 needs { sql.Db } fails { sql.Error } {
    sql"UPDATE users SET seen = false WHERE true".exec()?
}
```

```py
from psycopg import Connection


def reset(conn: Connection) -> None:
    conn.execute("UPDATE users SET seen = false WHERE true")
```

```rs
pub fn reset() -> sqlx::Query {
    sqlx::query("UPDATE users SET seen = false WHERE true")
}
```
