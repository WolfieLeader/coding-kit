# A query names the columns it needs

`SELECT *` reads every column from disk and sends it over the network, and next month's `password_hash` with them.

Checked by `require-select-columns` (TypeScript), `unqueryvet` (Go) and nothing yet (Blood).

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
