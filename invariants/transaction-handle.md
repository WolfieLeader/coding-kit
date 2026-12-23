# A transaction's work runs on the transaction

A query on the outer handle, inside the callback, runs outside the transaction: a rollback doesn't undo it, and it can wait forever for a second connection from a full pool.

Checked by `drizzle-no-outer-db-in-tx` (TypeScript) and `txscope` (Go).

> **No Blood case:** `sql.tx` replaces the `sql.Db` service inside it, so there is no outer handle to reach.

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
