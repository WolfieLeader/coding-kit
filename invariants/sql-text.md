# A value never becomes part of a query's text

A value pasted into a query can change what the query does: the name `' OR true --` deletes every user. Send the value beside the text, and pick a column's name from a fixed list.

Checked by `no-raw-sql-sinks` (TypeScript), `sqltext` (Go), `python-sql-injection` (Python), `sql-text` (Blood) and `rust-sql-injection` or `clippy::disallowed_methods` (Rust).

## Bad: a value pasted into the text

```ts
import type { Client } from "pg";

export async function remove(db: Client, name: string) {
  await db.query(`DELETE FROM users WHERE name = '${name}'`); // bad
}
```

```go
package store

import (
	"context"
	"database/sql"
	"fmt"
)

func remove(ctx context.Context, db *sql.DB, name string) error {
	if _, err := db.ExecContext(ctx, "DELETE FROM users WHERE name = '"+name+"'"); err != nil { // bad
		return fmt.Errorf("remove: %w", err)
	}
	return nil
}
```

```py
from psycopg import Connection


def remove(db: Connection, name: str) -> None:
    db.execute(f"DELETE FROM users WHERE name = '{name}'")  # bad
```

```blood
namespace app

pub fn remove(name: str) -> i64 needs { sql.Db } fails { sql.Error } {
    sql.exec("DELETE FROM users WHERE name = '$name'", [])? // bad
}
```

```rs
pub fn remove(name: &str) -> sqlx::Query {
    let text = format!("DELETE FROM users WHERE name = '{name}'");
    sqlx::query(sqlx::AssertSqlSafe(text)) // bad
}
```

## Bad: the same, through a driver with its own functions

```ts
import type { Sql } from "postgres";

export async function remove(sql: Sql, name: string) {
  await sql.unsafe(`DELETE FROM users WHERE name = '${name}'`); // bad
}
```

```go
package store

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
)

func remove(ctx context.Context, tx pgx.Tx, name string) error {
	if _, err := tx.Exec(ctx, "DELETE FROM users WHERE name = '"+name+"'"); err != nil { // bad
		return fmt.Errorf("remove: %w", err)
	}
	return nil
}
```

```py
from sqlalchemy import Connection


def remove(db: Connection, name: str) -> None:
    db.exec_driver_sql("DELETE FROM users WHERE name = '" + name + "'")  # bad
```

> **No Blood case:** every driver is behind the one `sql` package.

```rs
pub fn remove(name: &str) -> sqlx::Query {
    let text = format!("DELETE FROM users WHERE name = '{name}'");
    sqlx::raw_sql(sqlx::AssertSqlSafe(text)) // bad
}
```

## Bad: the caller names the column to sort by

```ts
import { sql } from "drizzle-orm";

export function sorted(order: string) {
  return sql`SELECT id FROM users ORDER BY ${sql.raw(order)}`; // bad
}
```

```go
package store

import (
	"context"
	"database/sql"
	"fmt"
)

func sorted(ctx context.Context, db *sql.DB, order string) (*sql.Rows, error) {
	return db.QueryContext(ctx, fmt.Sprintf("SELECT id FROM users ORDER BY %s", order)) // bad
}
```

```py
from sqlalchemy import TextClause, text


def in_order(order: str) -> TextClause:
    return text(f"SELECT id FROM users ORDER BY {order}")  # bad
```

```blood
namespace app

pub fn sorted(order: str) -> sql.Query {
    sql"SELECT id FROM users ORDER BY ${sql.unsafe_raw(order)}" // bad
}
```

```rs
pub fn sorted(order: &str) -> sqlx::Query {
    sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY {order}"))) // bad
}
```

## Bad: the caller sends the list that the column is checked against

```ts
import type { Context } from "hono";
import type { Client } from "pg";

export async function sorted(c: Context, db: Client) {
  const order = c.req.query("order") ?? "id";
  const fields = (c.req.query("fields") ?? "").split(",");
  if (!fields.includes(order)) return c.body(null, 400);
  return c.json(await db.query(`SELECT id FROM users ORDER BY ${order}`)); // bad
}
```

```go
package store

import (
	"database/sql"
	"net/http"
	"slices"
	"strings"
)

func sorted(db *sql.DB, r *http.Request) (*sql.Rows, error) {
	order := r.FormValue("order")
	if !slices.Contains(strings.Split(r.FormValue("fields"), ","), order) {
		return nil, http.ErrNotSupported
	}
	return db.QueryContext(r.Context(), "SELECT id FROM users ORDER BY "+order) // bad
}
```

```py
from psycopg import Connection, Cursor
from starlette.requests import Request


def in_order(request: Request, db: Connection) -> Cursor:
    order = request.query_params.get("order", "id")
    fields = request.query_params.get("fields", "").split(",")
    if order not in fields:
        raise ValueError(order)
    return db.execute(f"SELECT id FROM users ORDER BY {order}")  # bad
```

```blood
namespace app

pub fn sorted(order: str, fields: Set<str>) -> sql.Query {
    if !fields.contains(order) { return sql"SELECT id FROM users" }
    sql"SELECT id FROM users ORDER BY ${sql.unsafe_raw(order)}" // bad
}
```

```rs
pub fn sorted(order: &str, raw_fields: &str) -> Option<sqlx::Query> {
    let fields: Vec<&str> = raw_fields.split(',').collect();
    if !fields.contains(&order) {
        return None;
    }
    Some(sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY {order}")))) // bad
}
```

## Bad: the text goes through our own function

```ts
import type { Client } from "pg";

async function run(db: Client, text: string) {
  await db.query(text);
}

export async function remove(db: Client, name: string) {
  await run(db, `DELETE FROM users WHERE name = '${name}'`); // bad
}
```

```go
package store

import (
	"context"
	"database/sql"
	"fmt"
)

func run(ctx context.Context, db *sql.DB, text string) error {
	if _, err := db.ExecContext(ctx, text); err != nil {
		return fmt.Errorf("run: %w", err)
	}
	return nil
}

func remove(ctx context.Context, db *sql.DB, name string) error {
	return run(ctx, db, "DELETE FROM users WHERE name = '"+name+"'") // bad
}
```

```py
from psycopg import Connection


def run(db: Connection, query: str) -> None:
    db.execute(query)  # bad


def remove(db: Connection, name: str) -> None:
    run(db, f"DELETE FROM users WHERE name = '{name}'")
```

```blood
namespace app

fn run(text: str) -> i64 needs { sql.Db } fails { sql.Error } {
    sql.exec(text, [])?
}

pub fn remove(name: str) -> i64 needs { sql.Db } fails { sql.Error } {
    run("DELETE FROM users WHERE name = '$name'")? // bad
}
```

```rs
fn run(text: &str) -> sqlx::Query {
    sqlx::query(sqlx::AssertSqlSafe(text)) // bad
}

pub fn remove(name: &str) -> sqlx::Query {
    run(&format!("DELETE FROM users WHERE name = '{name}'"))
}
```

## Good: the value beside the text

```ts
import type { Client } from "pg";

export async function remove(db: Client, name: string) {
  await db.query("DELETE FROM users WHERE name = $1", [name]);
}
```

```go
package store

import (
	"context"
	"database/sql"
	"fmt"
)

func remove(ctx context.Context, db *sql.DB, name string) error {
	if _, err := db.ExecContext(ctx, "DELETE FROM users WHERE name = $1", name); err != nil {
		return fmt.Errorf("remove: %w", err)
	}
	return nil
}
```

```py
from psycopg import Connection


def remove(db: Connection, name: str) -> None:
    db.execute("DELETE FROM users WHERE name = %s", (name,))
```

```blood
namespace app

pub fn remove(name: str) -> i64 needs { sql.Db } fails { sql.Error } {
    sql"DELETE FROM users WHERE name = $name".exec()?
}
```

```rs
pub fn remove(name: &str) -> sqlx::Query {
    sqlx::query("DELETE FROM users WHERE name = $1").bind(name)
}
```

## Look-alike: the caller picks one of our own texts

```ts
import { sql } from "drizzle-orm";

export function sorted(byName: boolean) {
  return byName ? sql`SELECT id FROM users ORDER BY name` : sql`SELECT id FROM users ORDER BY id`;
}
```

```go
package store

import (
	"context"
	"database/sql"
)

func sorted(ctx context.Context, db *sql.DB, byName bool) (*sql.Rows, error) {
	text := "SELECT id FROM users ORDER BY id"
	if byName {
		text = "SELECT id FROM users ORDER BY name"
	}
	return db.QueryContext(ctx, text)
}
```

```py
from psycopg import Connection, Cursor


def in_order(db: Connection, *, by_name: bool) -> Cursor:
    query = "SELECT id FROM users ORDER BY id"
    if by_name:
        query = "SELECT id FROM users ORDER BY name"
    return db.execute(query)
```

```blood
namespace app

pub fn sorted(by_name: bool) -> sql.Query {
    if by_name { sql"SELECT id FROM users ORDER BY name" } else { sql"SELECT id FROM users ORDER BY id" }
}
```

```rs
pub fn sorted(by_name: bool) -> sqlx::Query {
    let text = if by_name {
        "SELECT id FROM users ORDER BY name"
    } else {
        "SELECT id FROM users ORDER BY id"
    };
    sqlx::query(text)
}
```

## Look-alike: a long text in two parts

```ts
import type { Client } from "pg";

export async function active(db: Client) {
  return await db.query("SELECT id FROM users " + "WHERE active");
}
```

```go
package store

import (
	"context"
	"database/sql"
)

const active = "WHERE active"

func list(ctx context.Context, db *sql.DB) (*sql.Rows, error) {
	return db.QueryContext(ctx, "SELECT id FROM users "+active)
}
```

```py
from psycopg import Connection, Cursor

ACTIVE = "WHERE active"


def active(db: Connection) -> Cursor:
    return db.execute("SELECT id FROM users " + ACTIVE)
```

```blood
namespace app

const ACTIVE: str = "WHERE active"

pub fn stop() -> i64 needs { sql.Db } fails { sql.Error } {
    sql.exec("UPDATE users SET seen = true $ACTIVE", [])?
}
```

```rs
pub fn active() -> sqlx::Query {
    sqlx::query(concat!("SELECT id FROM users ", "WHERE active"))
}
```

## Look-alike: a name that is checked against our own list

```ts
import type { Client } from "pg";

const COLUMNS: ReadonlySet<string> = new Set(["id", "name"]);

export async function sorted(db: Client, column: string) {
  if (!COLUMNS.has(column)) throw new Error("no such column");
  return await db.query(`SELECT id FROM users ORDER BY ${column}`);
}
```

```go
package store

import (
	"context"
	"database/sql"
	"errors"
)

var (
	columns   = map[string]bool{"id": true, "name": true}
	errColumn = errors.New("no such column")
)

func sorted(ctx context.Context, db *sql.DB, column string) (*sql.Rows, error) {
	if !columns[column] {
		return nil, errColumn
	}
	return db.QueryContext(ctx, "SELECT id FROM users ORDER BY "+column)
}
```

```py
from psycopg import Connection, Cursor

COLUMNS = frozenset({"id", "name"})


def in_order(db: Connection, column: str) -> Cursor:
    if column not in COLUMNS:
        raise ValueError(column)
    return db.execute(f"SELECT id FROM users ORDER BY {column}")
```

```blood
namespace app

pub fn sorted(column: str) -> sql.Query {
    let order = match column {
        "name" => "name",
        _ => "id",
    }
    sql"SELECT id FROM users ORDER BY ${sql.unsafe_raw(order)}"
}
```

```rs
#[expect(clippy::disallowed_methods, reason = "the name comes from COLUMNS")]
pub fn sorted(column: &str) -> Result<sqlx::Query, &'static str> {
    const COLUMNS: &[&str] = &["id", "name"];
    if !COLUMNS.contains(&column) {
        return Err("no such column");
    }
    Ok(sqlx::query(sqlx::AssertSqlSafe(format!("SELECT id FROM users ORDER BY {column}"))))
}
```

## Look-alike: the value is built from parts, and still goes beside the text

```ts
import type { Client } from "pg";

export async function search(db: Client, name: string) {
  return await db.query("SELECT id FROM users WHERE name LIKE $1", [`%${name}%`]);
}
```

```go
package store

import (
	"context"
	"database/sql"
)

func search(ctx context.Context, db *sql.DB, name string) (*sql.Rows, error) {
	return db.QueryContext(ctx, "SELECT id FROM users WHERE name LIKE $1", "%"+name+"%")
}
```

```py
from psycopg import Connection, Cursor


def search(db: Connection, name: str) -> Cursor:
    return db.execute("SELECT id FROM users WHERE name LIKE %s", (f"%{name}%",))
```

```blood
namespace app

pub fn search(name: str) -> sql.Query {
    let pattern = "%$name%"
    sql"SELECT id FROM users WHERE name LIKE $pattern"
}
```

```rs
pub async fn search(pool: &sqlx::Pool, name: &str) -> Result<Vec<sqlx::Row>, String> {
    sqlx::query("SELECT id FROM users WHERE name LIKE $1").bind(format!("%{name}%")).fetch_all(pool).await
}
```
