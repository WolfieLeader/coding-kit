# A query names the columns it needs

`SELECT *` reads every column from disk and sends it over the network, and next month's `password_hash` with them.

Checked by `require-select-columns` (TypeScript), `unqueryvet` (Go) and nothing yet (Blood).

> **No Python case:** its kit has no rule to compare yet.

> **No Rust case:** the Rust kit has no dedicated rule for this invariant yet.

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
