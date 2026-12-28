# A transaction's work runs on the transaction

A query on the outer handle, inside the callback, runs outside the transaction: a rollback doesn't undo it, and it can wait forever for a second connection from a full pool.

Checked by `drizzle-no-outer-db-in-tx` (TypeScript), `txscope` (Go) and `sql-tx` (Blood).

> **No Python case:** its kit has no rule to compare yet.

> **No Rust case:** the Rust kit has no dedicated rule for this invariant yet.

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
