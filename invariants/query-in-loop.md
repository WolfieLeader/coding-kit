# A list is one query

A query for each item is a trip to the database for each item. With 3 rows nobody notices, and with 500 the page takes seconds.

Checked by `no-query-in-loop` (TypeScript) and `queryloop` (Go).

> **No Python case:** its kit has no rule to compare yet.
>
> **No Blood case:** its kit has no rule to compare yet.
>
> **No Rust case:** its kit has no rule to compare yet.

## Bad: a query for each key

```ts
import { eq } from "drizzle-orm";
import { db } from "./db.ts";
import { users } from "./schema.ts";

export async function owners(ids: readonly number[]): Promise<string[]> {
  const names: string[] = [];
  for (const id of ids) {
    const [owner] = await db.select({ name: users.name }).from(users).where(eq(users.id, id)); // bad
    if (owner) names.push(owner.name);
  }
  return names;
}
```

```go
package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

func owners(ctx context.Context, conn *pgx.Conn, ids []int64) ([]string, error) {
	names := make([]string, len(ids))
	for i, id := range ids {
		if err := conn.QueryRow(ctx, "SELECT name FROM users WHERE id = $1", id).Scan(&names[i]); err != nil { // bad
			return nil, err
		}
	}
	return names, nil
}
```

## Good: one query for all the keys

```ts
import { inArray } from "drizzle-orm";
import { db } from "./db.ts";
import { users } from "./schema.ts";

export const owners = (ids: readonly number[]) =>
  db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, ids));
```

```go
package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

func forget(ctx context.Context, conn *pgx.Conn, ids []int64) error {
	_, err := conn.Exec(ctx, "DELETE FROM sessions WHERE user_id = ANY($1)", ids)
	return err
}
```

## Look-alike: as many queries as the code says

```ts
import { eq } from "drizzle-orm";
import { db } from "./db.ts";
import { users } from "./schema.ts";

export async function byRole(): Promise<number[]> {
  const counts: number[] = [];
  for (const role of ["admin", "member"]) {
    const rows = await db.select({ id: users.id }).from(users).where(eq(users.role, role));
    counts.push(rows.length);
  }
  return counts;
}
```

```go
package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

func forget(ctx context.Context, conn *pgx.Conn) error {
	for _, kind := range []string{"day", "week"} {
		if _, err := conn.Exec(ctx, "DELETE FROM reports WHERE kind = $1", kind); err != nil {
			return err
		}
	}
	return nil
}
```

## Look-alike: a part of the list at a time

```ts
import { inArray } from "drizzle-orm";
import { db } from "./db.ts";
import { users } from "./schema.ts";

export async function owners(parts: readonly (readonly number[])[]): Promise<number> {
  let found = 0;
  for (const ids of parts) {
    const rows = await db.select({ id: users.id }).from(users).where(inArray(users.id, ids));
    found += rows.length;
  }
  return found;
}
```

```go
package store

import (
	"context"
	"slices"

	"github.com/jackc/pgx/v5"
)

func forget(ctx context.Context, conn *pgx.Conn, ids []int64) error {
	for part := range slices.Chunk(ids, 500) {
		if _, err := conn.Exec(ctx, "DELETE FROM sessions WHERE user_id = ANY($1)", part); err != nil {
			return err
		}
	}
	return nil
}
```
