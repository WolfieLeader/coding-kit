# A transaction's work runs on the transaction

A query on the outer handle, inside the callback, runs outside the transaction: a rollback doesn't undo it, and it can wait forever for a second connection from a full pool.

Checked by `drizzle-no-outer-db-in-tx` (TypeScript) and `txscope` (Go).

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

type runner interface {
	Exec(ctx context.Context, sql string, args ...any) (any, error)
}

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
