# The database does the counting

Two requests read the same balance, and the second one writes over what the first took away. Let the database add to what is there by then, or lock the row first.

Checked by `no-stale-write` (TypeScript), `stalewrite` (Go) and `stale-write` (Blood).

> **No Python case:** its kit has no rule to compare yet.

> **No Rust case:** the Rust kit has no dedicated rule for this invariant yet.

## Bad: a balance is read, and written back smaller

```ts
import { eq } from "drizzle-orm";

import { accounts, db } from "./db.ts";

export async function spend(id: number, amount: number) {
  const [account] = await db.select({ balance: accounts.balance }).from(accounts).where(eq(accounts.id, id)).limit(1);
  if (!account || account.balance < amount) return false;
  await db.update(accounts).set({ balance: account.balance - amount }).where(eq(accounts.id, id)); // bad
  return true;
}
```

```go
package accounts

import (
	"context"
	"database/sql"
	"fmt"
)

func spend(ctx context.Context, db *sql.DB, id, amount int64) error {
	var balance int64
	if err := db.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id = $1", id).Scan(&balance); err != nil {
		return fmt.Errorf("read balance: %w", err)
	}
	if _, err := db.ExecContext(ctx, "UPDATE accounts SET balance = $1 WHERE id = $2", balance-amount, id); err != nil { // bad
		return fmt.Errorf("write balance: %w", err)
	}
	return nil
}
```

```blood
namespace app

pub fn spend(id: i64, amount: i64) needs { sql.Db } fails { sql.Error } {
    let balance = sql"SELECT balance FROM accounts WHERE id = $id".scalar<i64>()?
    let _ = sql"UPDATE accounts SET balance = ${balance - amount} WHERE id = $id".exec()? // bad
}
```

## Good: the database takes it away

```ts
import { and, eq, gte, sql } from "drizzle-orm";

import { accounts, db } from "./db.ts";

export async function spend(id: number, amount: number) {
  await db
    .update(accounts)
    .set({ balance: sql`${accounts.balance} - ${amount}` })
    .where(and(eq(accounts.id, id), gte(accounts.balance, amount)));
}
```

```go
package accounts

import (
	"context"
	"database/sql"
	"fmt"
)

func spend(ctx context.Context, db *sql.DB, id, amount int64) error {
	if _, err := db.ExecContext(ctx, "UPDATE accounts SET balance = balance - $1 WHERE id = $2 AND balance >= $1", amount, id); err != nil {
		return fmt.Errorf("spend: %w", err)
	}
	return nil
}
```

```blood
namespace app

pub fn spend(id: i64, amount: i64) -> bool needs { sql.Db } fails { sql.Error } {
    sql"UPDATE accounts SET balance = balance - $amount WHERE id = $id AND balance >= $amount".exec()? == 1
}
```

## Look-alike: the row is locked first

```ts
import { eq } from "drizzle-orm";

import { accounts, db } from "./db.ts";

export async function spend(id: number, amount: number) {
  await db.transaction(async (tx) => {
    const [account] = await tx.select({ balance: accounts.balance }).from(accounts).where(eq(accounts.id, id)).limit(1).for("update");
    if (!account) return;
    await tx.update(accounts).set({ balance: account.balance - amount }).where(eq(accounts.id, id));
  });
}
```

```go
package accounts

import (
	"context"
	"database/sql"
	"fmt"
)

func spend(ctx context.Context, tx *sql.Tx, id, amount int64) error {
	var balance int64
	if err := tx.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id = $1 FOR UPDATE", id).Scan(&balance); err != nil {
		return fmt.Errorf("read balance: %w", err)
	}
	if _, err := tx.ExecContext(ctx, "UPDATE accounts SET balance = $1 WHERE id = $2", balance-amount, id); err != nil {
		return fmt.Errorf("write balance: %w", err)
	}
	return nil
}
```

```blood
namespace app

pub fn spend(id: i64, amount: i64) needs { sql.Db } fails { sql.Error } {
    sql.tx(|mut tx: sql.Tx| -> () {
        let balance = tx.scalar<i64>(sql"SELECT balance FROM accounts WHERE id = $id FOR UPDATE")?
        let _ = tx.exec(sql"UPDATE accounts SET balance = ${balance - amount} WHERE id = $id")?
    })?
}
```

## Look-alike: the write fails when someone else was faster

```ts
import { and, eq } from "drizzle-orm";

import { accounts, db } from "./db.ts";

export async function spend(id: number, amount: number) {
  const [account] = await db.select({ balance: accounts.balance, version: accounts.version }).from(accounts).where(eq(accounts.id, id)).limit(1);
  if (!account) return;
  await db
    .update(accounts)
    .set({ balance: account.balance - amount, version: account.version + 1 })
    .where(and(eq(accounts.id, id), eq(accounts.version, account.version)));
}
```

```go
package accounts

import (
	"context"
	"database/sql"
	"fmt"
)

func spend(ctx context.Context, db *sql.DB, id, amount int64) error {
	var balance, version int64
	if err := db.QueryRowContext(ctx, "SELECT balance, version FROM accounts WHERE id = $1", id).Scan(&balance, &version); err != nil {
		return fmt.Errorf("read balance: %w", err)
	}
	const write = "UPDATE accounts SET balance = $1, version = version + 1 WHERE id = $2 AND version = $3"
	if _, err := db.ExecContext(ctx, write, balance-amount, id, version); err != nil {
		return fmt.Errorf("write balance: %w", err)
	}
	return nil
}
```

```blood
namespace app

pub fn spend(id: i64, amount: i64) -> bool needs { sql.Db } fails { sql.Error } {
    let balance = sql"SELECT balance FROM accounts WHERE id = $id".scalar<i64>()?
    sql"UPDATE accounts SET balance = ${balance - amount} WHERE id = $id AND balance = $balance".exec()? == 1
}
```
