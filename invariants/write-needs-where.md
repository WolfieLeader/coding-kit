# A write says which rows

An `UPDATE` or a `DELETE` with no `WHERE` changes every row, and it looks the same as one that somebody forgot to finish.

Checked by `drizzle-write-needs-where` (TypeScript), nothing yet (Go) and `sql-all-rows` (Blood).

> **No Python case:** its kit has no rule to compare yet.

> **No Rust case:** the Rust kit has no dedicated rule for this invariant yet.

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
