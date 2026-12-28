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

**It is wrong about** a function that the callback keeps for later, such as a message to send after the commit. Build that list from the callback's result, after the transaction.
