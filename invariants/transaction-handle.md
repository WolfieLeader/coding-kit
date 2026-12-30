# A transaction's work runs on the transaction

A query on the outer handle, inside the callback, runs outside the transaction: a rollback doesn't undo it, and it can wait forever for a second connection from a full pool.

Checked by `drizzle-no-outer-db-in-tx` (TypeScript), `txscope` (Go), `transaction-handle` (Python), `sql-tx` (Blood) and `transaction-handle` (Rust).

## Bad: a write on the outer handle

```ts
import { db } from "./db.ts";
import { users } from "./schema.ts";

export const add = (name: string) =>
  db.transaction(async (tx) => {
    await tx.insert(users).values({ name });
    await db.insert(users).values({ name }); // bad
  });
```

```go
package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

func add(ctx context.Context, conn *pgx.Conn) error {
	return pgx.BeginFunc(ctx, conn, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "INSERT INTO users DEFAULT VALUES"); err != nil {
			return err
		}
		_, err := conn.Exec(ctx, "INSERT INTO users DEFAULT VALUES") // bad
		return err
	})
}
```

```blood
namespace app

pub fn add(name: str) needs { sql.Db } fails { sql.Error } {
    sql.tx(|mut tx: sql.Tx| -> () {
        let _ = tx.exec(sql"INSERT INTO users (name) VALUES ($name)")?
        let _ = sql"INSERT INTO users (name) VALUES ($name)".exec()? // bad
    })?
}
```

```py
from app.db import pool


async def add(name: str) -> None:
    async with pool.transaction() as tx:
        await tx.execute("INSERT INTO users (name) VALUES ($1)", name)
        await pool.execute("INSERT INTO users (name) VALUES ($1)", name)  # bad
```

```rs
pub async fn add(pool: &sqlx::PgPool, name: &str) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("INSERT INTO users (name) VALUES ($1)").bind(name).execute(&mut *tx).await?;
    sqlx::query("INSERT INTO users (name) VALUES ($1)").bind(name).execute(pool).await?; // bad
    tx.commit().await
}
```

## Bad: the outer handle is a field

```ts
import { users } from "./schema.ts";

export class Store {
  constructor(private readonly db: Database) {}
  add(name: string) {
    return this.db.transaction(async (tx) => {
      await tx.insert(users).values({ name });
      await this.db.insert(users).values({ name }); // bad
    });
  }
}
```

```go
package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

type Store struct{ conn *pgx.Conn }

func (s *Store) add(ctx context.Context) error {
	return pgx.BeginFunc(ctx, s.conn, func(tx pgx.Tx) error {
		_, err := s.conn.Exec(ctx, "INSERT INTO users DEFAULT VALUES") // bad
		return err
	})
}
```

> **No Blood case:** the handle is the `sql.Db` service, never a field.

```py
from sqlalchemy import Engine, text


class Store:
    def __init__(self, engine: Engine) -> None:
        self.engine = engine

    def add(self, name: str) -> None:
        with self.engine.begin() as tx:
            tx.execute(text("INSERT INTO users (name) VALUES (:name)"), {"name": name})
            with self.engine.connect() as conn:  # bad
                conn.execute(text("INSERT INTO users (name) VALUES (:name)"), {"name": name})
```

```rs
pub struct Store {
    pool: sqlx::PgPool,
}

impl Store {
    pub async fn add(&self, name: &str) -> Result<(), sqlx::Error> {
        let mut tx = self.pool.begin().await?;
        sqlx::query("INSERT INTO users (name) VALUES ($1)").bind(name).execute(&mut *tx).await?;
        sqlx::query("INSERT INTO users (name) VALUES ($1)").bind(name).execute(&self.pool).await?; // bad
        tx.commit().await
    }
}
```

## Bad: the outer handle is passed to a helper

```ts
import { db } from "./db.ts";
import { addUser } from "./users.ts";

export const add = (name: string) =>
  db.transaction(async (tx) => {
    await addUser(tx, name);
    await addUser(db, name); // bad
  });
```

```go
package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

func addUser(context.Context, any, string) error { return nil }

func add(ctx context.Context, conn *pgx.Conn) error {
	return pgx.BeginFunc(ctx, conn, func(tx pgx.Tx) error {
		if err := addUser(ctx, tx, "a"); err != nil {
			return err
		}
		return addUser(ctx, conn, "b") // bad
	})
}
```

```blood
namespace app

fn add_user(name: str) needs { sql.Db } fails { sql.Error } {
    let _ = sql"INSERT INTO users (name) VALUES ($name)".exec()?
}

pub fn add(name: str) needs { sql.Db } fails { sql.Error } {
    sql.tx(|mut tx: sql.Tx| -> () {
        let _ = tx.exec(sql"INSERT INTO users (name) VALUES ($name)")?
        add_user(name)? // bad
    })?
}
```

```py
from app.db import pool
from app.users import add_user


async def add(name: str) -> None:
    async with pool.transaction() as tx:
        await add_user(tx, name)
        await add_user(pool, name)  # bad
```

```rs
async fn add_user(db: impl sqlx::Executor, name: &str) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT INTO users (name) VALUES ($1)").bind(name).execute(db).await?;
    Ok(())
}

pub async fn add(pool: &sqlx::PgPool, name: &str) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;
    add_user(&mut *tx, name).await?;
    add_user(pool, name).await?; // bad
    tx.commit().await
}
```

## Bad: the store opens the transaction, and its handle is a field

```ts
import { addUser } from "./users.ts";

export class Store {
  constructor(private readonly db: Database) {}
  add(name: string) {
    return this.db.transaction(async (tx) => {
      await addUser(tx, name);
      await addUser(this.db, name); // bad
    });
  }
}
```

```go
package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

type Store struct{ conn *pgx.Conn }

func (s *Store) InTx(ctx context.Context, run func(tx pgx.Tx) error) error {
	return pgx.BeginFunc(ctx, s.conn, run)
}

func addUser(context.Context, any, string) error { return nil }

func (s *Store) add(ctx context.Context) error {
	return s.InTx(ctx, func(tx pgx.Tx) error {
		return addUser(ctx, s.conn, "a") // bad
	})
}
```

> **No Blood case:** the handle is the `sql.Db` service, never a field.

```py
from app.users import add_user


class Store:
    async def add(self, name: str) -> None:
        async with self.in_tx() as tx:
            await add_user(tx, name)
            await add_user(self.pool, name)  # bad
```

```rs
use sqlx::{Error, Executor, PgPool, Postgres, Transaction};

async fn add_user(db: impl Executor, name: &str) -> Result<(), Error> {
    sqlx::query("INSERT INTO users (name) VALUES ($1)").bind(name).execute(db).await?;
    Ok(())
}

pub struct Store {
    pool: PgPool,
}

impl Store {
    async fn in_tx(&self) -> Result<Transaction<'static, Postgres>, Error> {
        self.pool.begin().await
    }

    pub async fn add(&self, name: &str) -> Result<(), Error> {
        let mut tx = self.in_tx().await?;
        add_user(&mut *tx, name).await?;
        add_user(&self.pool, name).await?; // bad
        tx.commit().await
    }
}
```

## Bad: our own helper opens the transaction

```ts
import { db } from "./db.ts";
import { withRetries } from "./retries.ts";
import { users } from "./schema.ts";

export const add = (name: string) =>
  withRetries(async (tx) => {
    await tx.insert(users).values({ name });
    await db.insert(users).values({ name }); // bad
  });
```

```go
package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

func withRetries(ctx context.Context, conn *pgx.Conn, run func(tx pgx.Tx) error) error {
	return pgx.BeginFunc(ctx, conn, run)
}

func add(ctx context.Context, conn *pgx.Conn) error {
	return withRetries(ctx, conn, func(tx pgx.Tx) error {
		_, err := conn.Exec(ctx, "INSERT INTO users DEFAULT VALUES") // bad
		return err
	})
}
```

```blood
namespace app

fn in_transaction(run: |mut sql.Tx| -> () from { run }) needs { sql.Db } fails { sql.Error } {
    sql.tx(|mut tx: sql.Tx| -> () { run(mut tx) })?
}

pub fn add(name: str) needs { sql.Db } fails { sql.Error } {
    in_transaction(|mut tx: sql.Tx| -> () {
        let _ = (try tx.exec(sql"INSERT INTO users (name) VALUES ($name)")).ok()
        let _ = (try sql"INSERT INTO users (name) VALUES ($name)".exec()).ok() // bad
    })?
}
```

```py
from app.db import pool
from app.retries import with_retries


async def add(name: str) -> None:
    async with with_retries() as tx:
        await tx.execute("INSERT INTO users (name) VALUES ($1)", name)
        await pool.execute("INSERT INTO users (name) VALUES ($1)", name)  # bad
```

```rs
use sqlx::{Error, PgPool, Postgres, Transaction};

async fn with_retries<F>(pool: &PgPool, run: F) -> Result<(), Error>
where
    F: AsyncFn(&mut Transaction<'static, Postgres>) -> Result<(), Error>,
{
    let mut tx = pool.begin().await?;
    run(&mut tx).await?;
    tx.commit().await
}

pub async fn add(pool: &PgPool, name: &str) -> Result<(), Error> {
    with_retries(pool, async |tx| {
        sqlx::query("INSERT INTO users (name) VALUES ($1)").bind(name).execute(&mut **tx).await?;
        sqlx::query("INSERT INTO users (name) VALUES ($1)").bind(name).execute(pool).await?; // bad
        Ok(())
    })
    .await
}
```

## Bad: the outer handle under another name

> **No Blood case:** the handle is the `sql.Db` service, never a variable.

```ts
import { db } from "./db.ts";
import { users } from "./schema.ts";

export async function add(name: string) {
  const other = db;
  await db.transaction(async (tx) => {
    await tx.insert(users).values({ name });
    await other.insert(users).values({ name }); // bad
  });
}
```

```go
package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

func add(ctx context.Context, conn *pgx.Conn) error {
	other := conn
	return pgx.BeginFunc(ctx, conn, func(tx pgx.Tx) error {
		_, err := other.Exec(ctx, "INSERT INTO users DEFAULT VALUES") // bad
		return err
	})
}
```

```py
from app.db import pool


async def add(name: str) -> None:
    other = pool
    async with pool.transaction() as tx:
        await tx.execute("INSERT INTO users (name) VALUES ($1)", name)
        await other.execute("INSERT INTO users (name) VALUES ($1)", name)  # bad
```

```rs
pub async fn add(pool: &sqlx::PgPool, name: &str) -> Result<(), sqlx::Error> {
    let other = pool.clone();
    let mut tx = pool.begin().await?;
    sqlx::query("INSERT INTO users (name) VALUES ($1)").bind(name).execute(&mut *tx).await?;
    sqlx::query("INSERT INTO users (name) VALUES ($1)").bind(name).execute(&other).await?; // bad
    tx.commit().await
}
```

## Bad: our own helper gets the outer handle

> **No Blood case:** the handle is the `sql.Db` service, never an argument.

```ts
import { users } from "./schema.ts";
import { withTx } from "./with-tx.ts";

export const add = (store: Database, name: string) =>
  withTx(store, async (tx) => {
    await tx.insert(users).values({ name });
    await store.insert(users).values({ name }); // bad
  });
```

```go
package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

func withTx(ctx context.Context, conn *pgx.Conn, run func(tx pgx.Tx) error) error {
	return pgx.BeginFunc(ctx, conn, run)
}

func add(ctx context.Context, store *pgx.Conn) error {
	return withTx(ctx, store, func(tx pgx.Tx) error {
		_, err := store.Exec(ctx, "INSERT INTO users DEFAULT VALUES") // bad
		return err
	})
}
```

```py
from app.transactions import with_tx


async def add(store: Database, name: str) -> None:
    async with with_tx(store) as tx:
        await tx.execute("INSERT INTO users (name) VALUES ($1)", name)
        await store.execute("INSERT INTO users (name) VALUES ($1)", name)  # bad
```

```rs
use sqlx::{Error, PgPool, Postgres, Transaction};

async fn begin_tx(store: &PgPool) -> Result<Transaction<'static, Postgres>, Error> {
    store.begin().await
}

pub async fn add(store: &PgPool, name: &str) -> Result<(), Error> {
    let mut tx = begin_tx(store).await?;
    sqlx::query("INSERT INTO users (name) VALUES ($1)").bind(name).execute(&mut *tx).await?;
    sqlx::query("INSERT INTO users (name) VALUES ($1)").bind(name).execute(store).await?; // bad
    tx.commit().await
}
```

## Bad: the callback has a name

```ts
import { db } from "./db.ts";
import { users } from "./schema.ts";

async function addUser(tx: Transaction) {
  await tx.insert(users).values({ name: "a" });
  await db.insert(users).values({ name: "b" }); // bad
}

export const add = () => db.transaction(addUser);

export class Store {
  constructor(private readonly db: Database) {}
  addOne = async (tx: Transaction) => {
    await tx.insert(users).values({ name: "a" });
    await this.db.insert(users).values({ name: "b" }); // bad
  };
  add() {
    return this.db.transaction(this.addOne);
  }
}
```

```go
package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

type Store struct{ conn *pgx.Conn }

var pool *pgx.Conn

func addUser(tx pgx.Tx) error {
	_, err := pool.Exec(context.Background(), "INSERT INTO users DEFAULT VALUES") // bad
	return err
}

func (s *Store) addOne(tx pgx.Tx) error {
	_, err := s.conn.Exec(context.Background(), "INSERT INTO users DEFAULT VALUES") // bad
	return err
}

func (s *Store) add(ctx context.Context) error {
	if err := pgx.BeginFunc(ctx, pool, addUser); err != nil {
		return err
	}
	return pgx.BeginFunc(ctx, s.conn, s.addOne)
}
```

```blood
namespace app

priv fn add_user(name: str) needs { sql.Db } {
    let _ = (try sql"INSERT INTO users (name) VALUES ($name)".exec()).ok()
}

priv fn add_one() needs { sql.Db } { add_user("a") }

priv fn in_transaction(run: () -> () from { run }) needs { sql.Db } fails { sql.Error } {
    sql.tx(|mut tx: sql.Tx| -> () {
        let _ = tx.exec(sql"DELETE FROM drafts WHERE name = 'a'")?
        run()
    })?
}

pub fn add(names: Vec<str>) needs { sql.Db } fails { sql.Error } {
    in_transaction(add_one)? // bad
    sql.tx(|mut tx: sql.Tx| -> () {
        let _ = tx.exec(sql"DELETE FROM drafts WHERE name = 'b'")?
        names.for_each(add_user) // bad
    })?
}
```

```py
from app.db import pool


async def add_user(tx: Transaction) -> None:
    await tx.execute("INSERT INTO users (name) VALUES ('a')")
    await pool.execute("INSERT INTO users (name) VALUES ('b')")  # bad


async def add() -> None:
    await pool.run_in_transaction(add_user)


class Store:
    async def add_one(self, tx: Transaction) -> None:
        await tx.execute("INSERT INTO users (name) VALUES ('a')")
        await self.pool.execute("INSERT INTO users (name) VALUES ('b')")  # bad

    async def add(self) -> None:
        await self.pool.run_in_transaction(self.add_one)
```

```rs
use sqlx::{Error, PgPool, Postgres, Transaction};

pub struct Store {
    pool: PgPool,
}

impl Store {
    async fn add_one(&self, tx: &mut Transaction<'static, Postgres>) -> Result<(), Error> {
        sqlx::query("INSERT INTO users (name) VALUES ('a')").execute(&mut **tx).await?;
        sqlx::query("INSERT INTO users (name) VALUES ('b')").execute(&self.pool).await?; // bad
        Ok(())
    }

    pub async fn add(&self) -> Result<(), Error> {
        let mut tx = self.pool.begin().await?;
        self.add_one(&mut tx).await?;
        tx.commit().await
    }
}
```

## Bad: a helper of the store runs its query on the outer handle

> **TypeScript differs:** `drizzle-no-outer-db-in-tx` reads the callback, and not the helper that it calls.
>
> **Python differs:** `transaction-handle` reads the block, and not the helper that it calls.
>
> **Rust differs:** `transaction-handle` reads one function, and not the helper that it calls.

```ts
import { db } from "./db.ts";
import { users } from "./schema.ts";

export class Store {
  async add(name: string): Promise<void> {
    await db.insert(users).values({ name });
  }

  async addTwo(): Promise<void> {
    await db.transaction(async (tx) => {
      await tx.insert(users).values({ name: "a" });
      await this.add("b"); // bad
    });
  }
}
```

```go
package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

type store struct{ conn *pgx.Conn }

func (s *store) add(ctx context.Context) error {
	_, err := s.conn.Exec(ctx, "INSERT INTO users DEFAULT VALUES")
	return err
}

func (s *store) addTwo(ctx context.Context) error {
	return pgx.BeginFunc(ctx, s.conn, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "INSERT INTO users DEFAULT VALUES"); err != nil {
			return err
		}
		return s.add(ctx) // bad
	})
}
```

```py
from app.db import pool


class Store:
    async def add(self, name: str) -> None:
        await pool.execute("INSERT INTO users (name) VALUES ($1)", name)

    async def add_two(self) -> None:
        async with pool.transaction() as tx:
            await tx.execute("INSERT INTO users (name) VALUES ($1)", "a")
            await self.add("b")  # bad
```

```blood
namespace app

fn add(name: str) needs { sql.Db } fails { sql.Error } {
    let _ = sql"INSERT INTO users (name) VALUES ($name)".exec()?
}

pub fn add_two(name: str) needs { sql.Db } fails { sql.Error } {
    sql.tx(|mut tx: sql.Tx| -> () {
        let _ = tx.exec(sql"INSERT INTO users (name) VALUES ($name)")?
        add(name)? // bad
    })?
}
```

```rs
pub struct Store {
    pool: sqlx::PgPool,
}

impl Store {
    async fn add(&self, name: &str) -> Result<(), sqlx::Error> {
        sqlx::query("INSERT INTO users (name) VALUES ($1)").bind(name).execute(&self.pool).await?;
        Ok(())
    }

    pub async fn add_two(&self) -> Result<(), sqlx::Error> {
        let mut tx = self.pool.begin().await?;
        sqlx::query("INSERT INTO users (name) VALUES ($1)").bind("a").execute(&mut *tx).await?;
        self.add("b").await?; // bad
        tx.commit().await
    }
}
```

## Bad: the transaction has an explicit begin and commit

> **Python differs:** `transaction-handle` reads `async with pool.transaction()`, and no explicit `begin`.

> **No TypeScript case:** `db.transaction()` is the one way to begin in Drizzle, and it takes a callback.

```go
package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

func add(ctx context.Context, conn *pgx.Conn) error {
	tx, err := conn.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	if _, err := conn.Exec(ctx, "INSERT INTO users DEFAULT VALUES"); err != nil { // bad
		return err
	}
	return tx.Commit(ctx)
}
```

> **No Blood case:** `sql.tx` is the one way to begin, and it takes a callback.

```py
from app.db import pool


async def add(name: str) -> None:
    tx = await pool.begin()
    await pool.execute("INSERT INTO users (name) VALUES ($1)", name)  # bad
    await tx.commit()
```

```rs
pub async fn add(pool: &sqlx::PgPool, name: &str) -> Result<(), sqlx::Error> {
    let tx = pool.begin().await?;
    sqlx::query("INSERT INTO users (name) VALUES ($1)").bind(name).execute(pool).await?; // bad
    tx.commit().await
}
```

## Good: every query on the transaction

```ts
import { db } from "./db.ts";
import { users } from "./schema.ts";

export const add = (name: string) =>
  db.transaction(async (tx) => {
    await tx.insert(users).values({ name });
  });
```

```go
package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

func add(ctx context.Context, conn *pgx.Conn) error {
	return pgx.BeginFunc(ctx, conn, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, "INSERT INTO users DEFAULT VALUES")
		return err
	})
}
```

```blood
namespace app

pub fn add(name: str) needs { sql.Db } fails { sql.Error } {
    sql.tx(|mut tx: sql.Tx| -> () {
        let _ = tx.exec(sql"INSERT INTO users (name) VALUES ($name)")?
    })?
}
```

```py
from app.db import pool


async def add(name: str) -> None:
    async with pool.transaction() as tx:
        await tx.execute("INSERT INTO users (name) VALUES ($1)", name)
```

```rs
pub async fn add(pool: &sqlx::PgPool, name: &str) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("INSERT INTO users (name) VALUES ($1)").bind(name).execute(&mut *tx).await?;
    tx.commit().await
}
```

## Look-alike: a callback with a name that stays on the transaction

```ts
import { db } from "./db.ts";
import { users } from "./schema.ts";

async function addUser(tx: Transaction) {
  await tx.insert(users).values({ name: "a" });
}

export const add = () => db.transaction(addUser);
export const list = () => db.select({ name: users.name }).from(users);
```

```go
package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

func addUser(tx pgx.Tx) error {
	_, err := tx.Exec(context.Background(), "INSERT INTO users DEFAULT VALUES")
	return err
}

func add(ctx context.Context, conn *pgx.Conn) error {
	if err := pgx.BeginFunc(ctx, conn, addUser); err != nil {
		return err
	}
	_, err := conn.Exec(ctx, "ANALYZE users")
	return err
}
```

```blood
namespace app

priv fn add_user(mut tx: sql.Tx) needs { sql.Db } fails { sql.Error } {
    let _ = tx.exec(sql"INSERT INTO users (name) VALUES ('a')")?
}

pub fn add() needs { sql.Db } fails { sql.Error } {
    sql.tx(add_user)?
    let _ = sql"DELETE FROM drafts WHERE name = 'a'".exec()?
}
```

```py
from app.db import pool


async def add_user(tx: Transaction) -> None:
    await tx.execute("INSERT INTO users (name) VALUES ('a')")


async def add() -> None:
    await pool.run_in_transaction(add_user)
    await pool.execute("ANALYZE users")
```

```rs
use sqlx::{Error, PgPool, Postgres, Transaction};

async fn add_user(tx: &mut Transaction<'static, Postgres>) -> Result<(), Error> {
    sqlx::query("INSERT INTO users (name) VALUES ('a')").execute(&mut **tx).await?;
    Ok(())
}

pub async fn add(pool: &PgPool) -> Result<(), Error> {
    let mut tx = pool.begin().await?;
    add_user(&mut tx).await?;
    tx.commit().await?;
    sqlx::query("ANALYZE users").execute(pool).await?;
    Ok(())
}
```

## Look-alike: the outer handle after the transaction

```ts
import { db } from "./db.ts";
import { users } from "./schema.ts";

export async function add(name: string) {
  await db.transaction(async (tx) => {
    await tx.insert(users).values({ name });
  });
  return db.select({ name: users.name }).from(users);
}
```

```go
package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

func add(ctx context.Context, conn *pgx.Conn) error {
	err := pgx.BeginFunc(ctx, conn, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, "INSERT INTO users DEFAULT VALUES")
		return err
	})
	if err != nil {
		return err
	}
	_, err = conn.Exec(ctx, "ANALYZE users")
	return err
}
```

```blood
namespace app

pub fn add(name: str) -> i64 needs { sql.Db } fails { sql.Error } {
    sql.tx(|mut tx: sql.Tx| -> () {
        let _ = tx.exec(sql"INSERT INTO users (name) VALUES ($name)")?
    })?
    sql"DELETE FROM drafts WHERE name = $name".exec()?
}
```

```py
from app.db import pool


async def add(name: str) -> list[Record]:
    async with pool.transaction() as tx:
        await tx.execute("INSERT INTO users (name) VALUES ($1)", name)
    return await pool.fetch("SELECT name FROM users")
```

```rs
pub async fn add(pool: &sqlx::PgPool, name: &str) -> Result<Vec<sqlx::Row>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("INSERT INTO users (name) VALUES ($1)").bind(name).execute(&mut *tx).await?;
    tx.commit().await?;
    sqlx::query("SELECT name FROM users").fetch_all(pool).await
}
```

## Look-alike: a helper that gets the handle and the transaction

```ts
import { bind } from "./bind.ts";
import { db } from "./db.ts";

export const add = (name: string) => db.transaction((tx) => bind(db, tx).add(name));
```

```go
package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

type queries struct{}

func (queries) add(context.Context) error { return nil }

func bind(*pgx.Conn, pgx.Tx) queries { return queries{} }

func add(ctx context.Context, conn *pgx.Conn) error {
	return pgx.BeginFunc(ctx, conn, func(tx pgx.Tx) error {
		return bind(conn, tx).add(ctx)
	})
}
```

```blood
namespace app

fn add_user(name: str) needs { sql.Db } fails { sql.Error } {
    let _ = sql"INSERT INTO users (name) VALUES ($name)".exec()?
}

pub fn add(name: str) needs { sql.Db } fails { sql.Error } {
    sql.tx(|mut tx: sql.Tx| -> () {
        provide { sql.InTx(tx.id()) } { add_user(name)? }
    })?
}
```

```py
from app.bind import bind
from app.db import pool


async def add(name: str) -> None:
    async with pool.transaction() as tx:
        await bind(pool, tx).add(name)
```

```rs
use sqlx::{Error, PgPool, Postgres, Transaction};

async fn add_with(_pool: &PgPool, tx: &mut Transaction<'static, Postgres>, name: &str) -> Result<(), Error> {
    sqlx::query("INSERT INTO users (name) VALUES ($1)").bind(name).execute(&mut **tx).await?;
    Ok(())
}

pub async fn add(pool: &PgPool, name: &str) -> Result<(), Error> {
    let mut tx = pool.begin().await?;
    add_with(pool, &mut tx, name).await?;
    tx.commit().await
}
```

## Look-alike: work inside the callback that is no query

```ts
import { db } from "./db.ts";
import { logger } from "./logger.ts";
import { users } from "./schema.ts";

export const add = (name: string) =>
  db.transaction(async (tx) => {
    logger.info({ name }, "adding a user");
    await tx.insert(users).values({ name });
  });
```

```go
package store

import (
	"context"
	"log/slog"

	"github.com/jackc/pgx/v5"
)

type Store struct {
	conn   *pgx.Conn
	logger *slog.Logger
}

func (s *Store) add(ctx context.Context) error {
	return pgx.BeginFunc(ctx, s.conn, func(tx pgx.Tx) error {
		s.logger.InfoContext(ctx, "adding a user")
		_, err := tx.Exec(ctx, "INSERT INTO users DEFAULT VALUES")
		return err
	})
}
```

```blood
namespace app

pub fn add(name: str) needs { sql.Db, std.Log } fails { sql.Error } {
    sql.tx(|mut tx: sql.Tx| -> () {
        std.Log.info("adding a user", [])
        let _ = tx.exec(sql"INSERT INTO users (name) VALUES ($name)")?
    })?
}
```

```py
from app.db import pool
from app.logs import logger


async def add(name: str) -> None:
    async with pool.transaction() as tx:
        logger.info("adding a user", extra={"idle": pool.get_idle_size()})
        await tx.execute("INSERT INTO users (name) VALUES ($1)", name)
```

```rs
pub async fn add(pool: &sqlx::PgPool, name: &str) -> Result<u32, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let connections = pool.size();
    sqlx::query("INSERT INTO users (name) VALUES ($1)").bind(name).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(connections)
}
```
