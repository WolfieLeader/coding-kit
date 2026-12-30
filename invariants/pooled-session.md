# Nothing stays on a pool's connection

In PostgreSQL a `SET` without `LOCAL`, `set_config(..., false)`, `pg_advisory_lock` and `LISTEN` belong to the connection. A pool hands that connection to the next request, which then reads the rows of another tenant, or waits for a lock that nobody gives back.

Checked by `no-pooled-session-state` (TypeScript), `pooledsession` (Go), `pooled-session` (Python) and `pooled-session` (Rust).

> **No Blood case:** its kit has no rule to compare yet.

## Bad: a setting that outlives the request

```ts
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

export async function setTenant(db: NodePgDatabase, tenant: string) {
  await db.execute(sql`SELECT set_config('app.tenant', ${tenant}, false)`); // bad
}
```

```go
package store

import (
	"context"
	"database/sql"
	"fmt"
)

func setTenant(ctx context.Context, db *sql.DB, tenant string) error {
	if _, err := db.ExecContext(ctx, "SELECT set_config('app.tenant', $1, false)", tenant); err != nil { // bad
		return fmt.Errorf("set tenant: %w", err)
	}
	return nil
}
```

```py
from asyncpg import Pool


async def set_tenant(pool: Pool, tenant: str) -> None:
    await pool.execute("SELECT set_config('app.tenant', $1, false)", tenant)  # bad
```

```rs
pub async fn set_tenant(pool: &sqlx::PgPool, tenant: &str) -> Result<(), sqlx::Error> {
    sqlx::query("SELECT set_config('app.tenant', $1, false)").bind(tenant).execute(pool).await?; // bad
    Ok(())
}
```

## Bad: a SET that outlives its transaction

```ts
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

export async function slowReport(db: NodePgDatabase) {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SET statement_timeout = 0`); // bad
    await tx.execute(sql`REFRESH MATERIALIZED VIEW report`);
  });
}
```

```go
package store

import (
	"context"
	"database/sql"
	"fmt"
)

func slowReport(ctx context.Context, tx *sql.Tx) error {
	if _, err := tx.ExecContext(ctx, "SET statement_timeout = 0"); err != nil { // bad
		return fmt.Errorf("set timeout: %w", err)
	}
	if _, err := tx.ExecContext(ctx, "REFRESH MATERIALIZED VIEW report"); err != nil {
		return fmt.Errorf("refresh: %w", err)
	}
	return nil
}
```

```py
from sqlalchemy import Engine, text


def slow_report(engine: Engine) -> None:
    with engine.begin() as conn:
        conn.execute(text("SET statement_timeout = 0"))  # bad
        conn.execute(text("REFRESH MATERIALIZED VIEW report"))
```

```rs
pub async fn slow_report(pool: &sqlx::PgPool) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET statement_timeout = 0").execute(&mut *tx).await?; // bad
    sqlx::query("REFRESH MATERIALIZED VIEW report").execute(&mut *tx).await?;
    tx.commit().await
}
```

## Bad: a lock that another connection can't give back

```ts
import type { Pool } from "pg";

export async function lock(pool: Pool, job: number) {
  await pool.query("SELECT pg_advisory_lock($1)", [job]); // bad
}
```

```go
package store

import (
	"context"
	"database/sql"
	"fmt"
)

func lock(ctx context.Context, db *sql.DB, job int64) error {
	if _, err := db.ExecContext(ctx, "SELECT pg_advisory_lock($1)", job); err != nil { // bad
		return fmt.Errorf("lock: %w", err)
	}
	return nil
}
```

```py
from psycopg_pool import ConnectionPool


def lock(pool: ConnectionPool, job: int) -> None:
    with pool.connection() as conn:
        conn.execute("SELECT pg_advisory_lock(%s)", (job,))  # bad
```

```rs
pub async fn lock(pool: &sqlx::PgPool, job: i64) -> Result<(), sqlx::Error> {
    sqlx::query("SELECT pg_advisory_lock($1)").bind(job).execute(pool).await?; // bad
    Ok(())
}
```

## Bad: a LISTEN that hears nothing

```ts
import type { Pool } from "pg";

export async function follow(pool: Pool) {
  await pool.query("LISTEN orders"); // bad
}
```

```go
package store

import (
	"context"
	"database/sql"
	"fmt"
)

func follow(ctx context.Context, db *sql.DB) error {
	if _, err := db.ExecContext(ctx, "LISTEN orders"); err != nil { // bad
		return fmt.Errorf("listen: %w", err)
	}
	return nil
}
```

```py
from asyncpg import Pool


async def follow(pool: Pool) -> None:
    await pool.execute("LISTEN orders")  # bad
```

```rs
pub async fn follow(pool: &sqlx::PgPool) -> Result<(), sqlx::Error> {
    sqlx::query("LISTEN orders").execute(pool).await?; // bad
    Ok(())
}
```

## Bad: a temporary table that the next request finds

```ts
import type { Pool } from "pg";

export async function stage(pool: Pool) {
  await pool.query("CREATE TEMP TABLE staged (id bigint)"); // bad
}
```

```go
package store

import (
	"context"
	"database/sql"
	"fmt"
)

func stage(ctx context.Context, db *sql.DB) error {
	if _, err := db.ExecContext(ctx, "CREATE TEMP TABLE staged (id bigint)"); err != nil { // bad
		return fmt.Errorf("stage: %w", err)
	}
	return nil
}
```

```py
from asyncpg import Pool


async def stage(pool: Pool) -> None:
    await pool.execute("CREATE TEMP TABLE staged (id bigint)")  # bad
```

```rs
pub async fn stage(pool: &sqlx::PgPool) -> Result<(), sqlx::Error> {
    sqlx::query("CREATE TEMP TABLE staged (id bigint)").execute(pool).await?; // bad
    Ok(())
}
```

## Bad: a statement that another connection never prepared

```ts
import type { Pool } from "pg";

export async function prepare(pool: Pool) {
  await pool.query("PREPARE one_user AS SELECT id FROM users WHERE id = $1"); // bad
}
```

```go
package store

import (
	"context"
	"database/sql"
	"fmt"
)

func prepare(ctx context.Context, db *sql.DB) error {
	if _, err := db.ExecContext(ctx, "PREPARE one_user AS SELECT id FROM users WHERE id = $1"); err != nil { // bad
		return fmt.Errorf("prepare: %w", err)
	}
	return nil
}
```

```py
from asyncpg import Pool


async def prepare(pool: Pool) -> None:
    await pool.execute("PREPARE one_user AS SELECT id FROM users WHERE id = $1")  # bad
```

```rs
pub async fn prepare(pool: &sqlx::PgPool) -> Result<(), sqlx::Error> {
    sqlx::query("PREPARE one_user AS SELECT id FROM users WHERE id = $1").execute(pool).await?; // bad
    Ok(())
}
```

## Good: it ends with the transaction

```ts
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

export async function start(db: NodePgDatabase, tenant: string, job: number) {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL statement_timeout = 5000`);
    await tx.execute(sql`SELECT set_config('app.tenant', ${tenant}, true)`);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${job})`);
  });
}
```

```go
package store

import (
	"context"
	"database/sql"
	"fmt"
)

func start(ctx context.Context, tx *sql.Tx, tenant string, job int64) error {
	if _, err := tx.ExecContext(ctx, "SET LOCAL statement_timeout = 5000"); err != nil {
		return fmt.Errorf("set timeout: %w", err)
	}
	if _, err := tx.ExecContext(ctx, "SELECT set_config('app.tenant', $1, true)", tenant); err != nil {
		return fmt.Errorf("set tenant: %w", err)
	}
	if _, err := tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock($1)", job); err != nil {
		return fmt.Errorf("lock: %w", err)
	}
	return nil
}
```

```py
from asyncpg import Pool


async def start(pool: Pool, tenant: str, job: int) -> None:
    async with pool.acquire() as conn, conn.transaction():
        await conn.execute("SET LOCAL statement_timeout = 5000")
        await conn.execute("SELECT set_config('app.tenant', $1, true)", tenant)
        await conn.execute("SELECT pg_advisory_xact_lock($1)", job)
```

```rs
pub async fn start(pool: &sqlx::PgPool, tenant: &str, job: i64) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET LOCAL statement_timeout = 5000").execute(&mut *tx).await?;
    sqlx::query("SELECT set_config('app.tenant', $1, true)").bind(tenant).execute(&mut *tx).await?;
    sqlx::query("SELECT pg_advisory_xact_lock($1)").bind(job).execute(&mut *tx).await?;
    tx.commit().await
}
```

## Good: a temporary table that its transaction drops

```ts
import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

export async function stage(db: NodePgDatabase) {
  await db.transaction(async (tx) => {
    await tx.execute(sql`CREATE TEMP TABLE staged (id bigint) ON COMMIT DROP`);
  });
}
```

```go
package store

import (
	"context"
	"database/sql"
	"fmt"
)

func stage(ctx context.Context, tx *sql.Tx) error {
	if _, err := tx.ExecContext(ctx, "CREATE TEMP TABLE staged (id bigint) ON COMMIT DROP"); err != nil {
		return fmt.Errorf("stage: %w", err)
	}
	return nil
}
```

```py
from asyncpg import Pool


async def stage(pool: Pool) -> None:
    async with pool.acquire() as conn, conn.transaction():
        await conn.execute("CREATE TEMP TABLE staged (id bigint) ON COMMIT DROP")
```

```rs
pub async fn stage(pool: &sqlx::PgPool) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("CREATE TEMP TABLE staged (id bigint) ON COMMIT DROP").execute(&mut *tx).await?;
    tx.commit().await
}
```

## Look-alike: a value that reads like a setting

```ts
import type { Pool } from "pg";

export async function note(pool: Pool) {
  await pool.query("INSERT INTO notes (body) VALUES ($1)", ["SET app.tenant = 'a'"]);
}
```

```go
package store

import (
	"context"
	"database/sql"
	"fmt"
)

func note(ctx context.Context, db *sql.DB) error {
	if _, err := db.ExecContext(ctx, "INSERT INTO notes (body) VALUES ($1)", "SET app.tenant = 'a'"); err != nil {
		return fmt.Errorf("note: %w", err)
	}
	return nil
}
```

```py
from asyncpg import Pool


async def note(pool: Pool) -> None:
    await pool.execute("INSERT INTO notes (body) VALUES ($1)", "SET app.tenant = 'a'")
```

```rs
pub async fn note(pool: &sqlx::PgPool) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT INTO notes (body) VALUES ($1)").bind("SET app.tenant = 'a'").execute(pool).await?;
    Ok(())
}
```

## Look-alike: a RESET takes a setting back

> **TypeScript differs:** its rule is for a program behind a transaction pooler, where the setting that goes is the one of whoever has the connection now.

```ts
import type { Pool } from "pg";

export async function restore(pool: Pool) {
  await pool.query("RESET statement_timeout"); // reported
}
```

```go
package store

import (
	"context"
	"database/sql"
	"fmt"
)

func restore(ctx context.Context, db *sql.DB) error {
	if _, err := db.ExecContext(ctx, "RESET statement_timeout"); err != nil {
		return fmt.Errorf("restore: %w", err)
	}
	return nil
}
```

```py
from asyncpg import Pool


async def restore(pool: Pool) -> None:
    await pool.execute("RESET statement_timeout")
```

```rs
pub async fn restore(pool: &sqlx::PgPool) -> Result<(), sqlx::Error> {
    sqlx::query("RESET statement_timeout").execute(pool).await?;
    Ok(())
}
```

## Look-alike: the SET of an UPDATE

```ts
import type { Pool } from "pg";

export async function rename(pool: Pool, id: number, name: string) {
  await pool.query("UPDATE users\nSET name = $1 WHERE id = $2", [name, id]);
}
```

```go
package store

import (
	"context"
	"database/sql"
	"fmt"
)

func rename(ctx context.Context, db *sql.DB, id int64, name string) error {
	if _, err := db.ExecContext(ctx, "UPDATE users\nSET name = $1 WHERE id = $2", name, id); err != nil {
		return fmt.Errorf("rename: %w", err)
	}
	return nil
}
```

```py
from asyncpg import Pool


async def rename(pool: Pool, user_id: int, name: str) -> None:
    await pool.execute("UPDATE users\nSET name = $1 WHERE id = $2", name, user_id)
```

```rs
pub async fn rename(pool: &sqlx::PgPool, id: i64, name: &str) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE users\nSET name = $1 WHERE id = $2").bind(name).bind(id).execute(pool).await?;
    Ok(())
}
```

## Look-alike: a connection that the code holds

> **TypeScript differs:** it reads no types, so it can't tell a connection from a pool. The rule is for a program behind a transaction pooler, where a connection isn't its own either.

```ts
import type { Client } from "pg";

export async function prepare(client: Client) {
  await client.query("SET search_path = app"); // reported
}
```

```go
package store

import (
	"context"
	"database/sql"
	"fmt"
)

func prepare(ctx context.Context, conn *sql.Conn) error {
	if _, err := conn.ExecContext(ctx, "SET search_path = app"); err != nil {
		return fmt.Errorf("prepare: %w", err)
	}
	return nil
}
```

```py
from asyncpg import Connection


async def prepare(conn: Connection) -> None:
    await conn.execute("SET search_path = app")
```

```rs
pub async fn prepare(conn: &mut sqlx::PgConnection) -> Result<(), sqlx::Error> {
    sqlx::query("SET search_path = app").execute(conn).await?;
    Ok(())
}
```
