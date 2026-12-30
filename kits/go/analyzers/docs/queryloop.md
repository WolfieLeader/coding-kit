# queryloop

Send one query for all the keys, not one for each.

**Severity:** 🟡 Medium · **Stack:** Databases · **Runs:** Always

## Why

Each query is a trip to the database, and a loop makes them one after the other. With 3 rows nobody notices. With 500 the page takes seconds, and all of them wait for the same few connections.

## ❌ Bad

```go
import (
	"context"
	"database/sql"
)

func owners(ctx context.Context, db *sql.DB, ids []int64) ([]string, error) {
	names := make([]string, len(ids))
	for i, id := range ids {
		if err := db.QueryRowContext(ctx, "SELECT name FROM users WHERE id = $1", id).Scan(&names[i]); err != nil {
			return nil, err
		}
	}

	return names, nil
}
```

```go
import (
	"context"

	"github.com/jackc/pgx/v5"
)

func pay(ctx context.Context, tx pgx.Tx, orders map[int64]string) error {
	for id, method := range orders {
		if _, err := tx.Exec(ctx, "UPDATE orders SET paid_by = $2 WHERE id = $1", id, method); err != nil {
			return err
		}
	}

	return nil
}
```

## ✅ Good

One query for all the keys:

```go
import (
	"context"

	"github.com/jackc/pgx/v5"
)

func owners(ctx context.Context, tx pgx.Tx, ids []int64) (pgx.Rows, error) {
	return tx.Query(ctx, "SELECT id, name FROM users WHERE id = ANY($1)", ids)
}
```

Statements that can't be one, in one trip:

```go
import (
	"context"

	"github.com/jackc/pgx/v5"
)

func pay(ctx context.Context, tx pgx.Tx, orders map[int64]string) error {
	batch := &pgx.Batch{}
	for id, method := range orders {
		batch.Queue("UPDATE orders SET paid_by = $2 WHERE id = $1", id, method)
	}

	return tx.SendBatch(ctx, batch).Close()
}
```

A part of a long list at a time:

```go
import (
	"context"
	"slices"

	"github.com/jackc/pgx/v5"
)

func forget(ctx context.Context, tx pgx.Tx, ids []int64) error {
	for part := range slices.Chunk(ids, 500) {
		if _, err := tx.Exec(ctx, "DELETE FROM sessions WHERE user_id = ANY($1)", part); err != nil {
			return err
		}
	}

	return nil
}
```

## Details

`Exec`, `Query` and `QueryRow` of `database/sql`, `pgx` and an interface over them, also with `Context`, what `sqlx` adds, also as a function (`sqlx.Get(db, &name, query, id)`), and a method of sqlc's `Queries` or `Querier`, in a loop over a slice, a map, `slices.Values` or `maps.Keys` of one, `i < len(ids)`, also through `n := len(ids)`, or the rows of another query (`for rows.Next()`). The text has to be the same on each round, with a value of the item in it. A function that is called where it stands, `func() { … }()`, counts as part of the loop.

**These pass,** since one query for all wouldn't do the same, or gains nothing:

- **As many queries as the code says:** a list of three or fewer that is written out, `for i := range 3`.
- **Many keys a time:** `slices.Chunk(ids, 500)`, `i += 500`, or a query that gets a list.
- **Another query each round:** another text (`"ANALYZE " + table`), another database (`shard.Exec`), or a transaction that starts in the loop.
- **The same query each round:** one that tries again, or asks until nothing is left. So does a statement that ends the loop once it has worked, `if _, err := db.Exec(query, attempt, id); err == nil { return nil }`, and one that runs once: `if first == nil { first = … }`, or before a `return`. `if cache[id] == nil { cache[id] = … }` asks once for each key, and is reported.
- **Values that come one at a time,** from a channel.
- **SQLite,** which runs in the program itself: a package that imports a driver of it is only asked about a text with `$1`. So does what only SQLite reads, such as `INSERT OR IGNORE`.
- **A question about the database itself** (`pg_class`, `information_schema`), and an advisory lock, which has to be taken in order. A column such as `pg_customer_id` is none.
- **Code that runs once:** a file or a folder named after a migration, a schema, a seed, a backfill or a script. So do tests.

A prepared statement (`stmt.Exec`), GORM, and a query in a function that the loop calls aren't found.
