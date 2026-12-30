# stalewrite

Let the database count. Don't write a number that you read before.

**Severity:** 🟠 High · **Stack:** SQL · **Runs:** Always

## Why

Two requests read the same balance of 100. One takes 30 and writes 70, the other takes 50 and writes 50. Eighty were paid out, and only fifty are gone from the account.

## ❌ Bad

```go
import (
	"context"
	"database/sql"
)

func spend(ctx context.Context, db *sql.DB, id, amount int64) error {
	var balance int64
	if err := db.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id = $1", id).Scan(&balance); err != nil {
		return err
	}

	_, err := db.ExecContext(ctx, "UPDATE accounts SET balance = $1 WHERE id = $2", balance-amount, id)

	return err
}
```

## ✅ Good

```go
import (
	"context"
	"database/sql"
)

func spend(ctx context.Context, db *sql.DB, id, amount int64) error {
	_, err := db.ExecContext(ctx, "UPDATE accounts SET balance = balance - $1 WHERE id = $2 AND balance >= $1", amount, id)

	return err
}
```

```go
import (
	"context"
	"database/sql"
)

func spend(ctx context.Context, tx *sql.Tx, id, amount int64) error {
	var balance int64
	if err := tx.QueryRowContext(ctx, "SELECT balance FROM accounts WHERE id = $1 FOR UPDATE", id).Scan(&balance); err != nil {
		return err
	}

	_, err := tx.ExecContext(ctx, "UPDATE accounts SET balance = $1 WHERE id = $2", balance-amount, id)

	return err
}
```

## Details

An `UPDATE` whose value was read before, by `Scan`, `GetContext` of `sqlx` or the rows of `pgx`, with something added or taken away: `balance-amount`, `next := balance - amount`, `balance -= amount`, `max(0, balance-amount)`. The same for the parameters of a query that sqlc wrote (`UpdateAccountParams{Balance: account.Balance - amount}`), and for `db.Save(&account)` of GORM after `First`.

It passes when the function locks the row in a transaction (`FOR UPDATE`; without one the lock is gone before the next line; in a log line or an SQL comment it is no lock) or runs in a stricter isolation level (`SERIALIZABLE`), and when the `WHERE` compares the old value or the row's version, or asks whether this worker still holds the row (`claimed_by`, `lease_token`). SQLite refuses the second of two transactions that read and then write, so a `*sql.Tx` passes in a package that imports its driver.

It doesn't see a value that is multiplied, and in MySQL `REPEATABLE READ` passes although it lets both writes through.
