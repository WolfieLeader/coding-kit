# txscope

Inside a transaction, use `tx` and not the pool.

**Severity:** 🟠 High · **Stack:** Databases · **Runs:** Always

## Why

A query on the outer handle runs outside the transaction, so it stays when the rest is rolled back. It also takes a second connection, and under load every request can end up waiting for one.

## ❌ Bad

```go
import (
	"context"

	"github.com/jackc/pgx/v5"
)

func pay(ctx context.Context, conn *pgx.Conn, id int64) error {
	return pgx.BeginFunc(ctx, conn, func(tx pgx.Tx) error {
		_, err := conn.Exec(ctx, "INSERT INTO payments (order_id) VALUES ($1)", id)

		return err
	})
}
```

```go
import (
	"context"

	"github.com/jackc/pgx/v5/pgxpool"
)

type accounts struct{ pool *pgxpool.Pool }

func (r *accounts) debit(ctx context.Context) error {
	_, err := r.pool.Exec(ctx, "UPDATE accounts SET balance = balance - 1")

	return err
}

func (r *accounts) pay(ctx context.Context) error {
	tx, err := r.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	if err := r.debit(ctx); err != nil {
		return err
	}

	return tx.Commit(ctx)
}
```

## ✅ Good

```go
import (
	"context"

	"github.com/jackc/pgx/v5"
)

func pay(ctx context.Context, conn *pgx.Conn, id int64) error {
	return pgx.BeginFunc(ctx, conn, func(tx pgx.Tx) error {
		_, err := tx.Exec(ctx, "INSERT INTO payments (order_id) VALUES ($1)", id)

		return err
	})
}
```

## Details

Calling an outer DB/pool/queries handle inside a transaction callback closure (`pgx.BeginFunc`, `BeginTxFunc`, `InTx`-style helpers, and any function whose callback gets a `pgx.Tx` or `*sql.Tx`) instead of the callback's transaction parameter, or handing one to another function that doesn't get the transaction too. A handle is a type whose `Exec`/`Query` takes a context or the SQL first, sqlc's `Queries`/`Querier`, or a `*gorm.DB` that sends a query. The subquery in `tx.Where("id IN (?)", db.Model(row).Select("id"))` passes, since GORM only writes it into the query of `tx`. A handle may be a field, a variable of a package, or what a function returns (`s.handle().Exec`). The callback may also be a function or a method of the package that is passed by its name (`InTx(ctx, s.addUser)`), or a variable that holds one function. A `go` statement and a method named `Go` (`sync.WaitGroup`, `errgroup.Group`) pass: a goroutine must not share the connection. So do tests, which look through the pool at what others see.

The same holds between `tx, err := pool.Begin(ctx)` (`BeginTx`, `sqlx`'s `Beginx`, GORM's `Begin`) and its `Commit` or `Rollback`, also through a function that is named so, `rollback(ctx, tx)` or `closeTx(tx)`, for the handle that began it and for sqlc's `Queries`. Another field can be another database, and passes there. So does what is deferred, and the branch in which `Begin` failed. A `Rollback` counts when each way to the call has gone through one: not `if dryRun { tx.Rollback(ctx) }`. A `Commit` counts on any way, as in `if len(rows) > 0 { tx.Commit(ctx) }`.

A helper of the package that runs its query on an outer handle is reported where the transaction calls it: `r.debit(ctx)` that uses `r.pool`, also through a second helper. It passes when it gets the transaction, when its receiver was made of it, or when it takes its handle from the context (`handleFrom(ctx).Exec`).

**It is wrong about** a function that the callback keeps for later, such as a message to send after the commit. Build that list from the callback's result, after the transaction.
