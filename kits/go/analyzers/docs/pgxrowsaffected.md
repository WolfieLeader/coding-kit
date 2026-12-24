# pgxrowsaffected

Check that an `UPDATE` of one row found it.

**Severity:** 🟡 Medium · **Stack:** Databases · **Runs:** Always

## Why

An `UPDATE` that matches no row is no error. The caller thinks it was saved, and nothing changed.

## ❌ Bad

```go
import (
	"context"
	"database/sql"
)

func rename(ctx context.Context, db *sql.DB, id int64, name string) error {
	_, err := db.ExecContext(ctx, "UPDATE users SET name = $2 WHERE id = $1", id, name)

	return err
}
```

## ✅ Good

```go
import (
	"context"
	"database/sql"
)

func rename(ctx context.Context, db *sql.DB, id int64, name string) error {
	result, err := db.ExecContext(ctx, "UPDATE users SET name = $2 WHERE id = $1", id, name)
	if err != nil {
		return err
	}

	changed, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if changed == 0 {
		return sql.ErrNoRows
	}

	return nil
}
```

## Details

Discarding `pgconn.CommandTag` or `sql.Result` (`_, err := ...`) on a one-row `UPDATE` (a `WHERE` that sets to a parameter the row's `id` or `uuid`, its version, or a token with an `IS NULL` or `= false` term beside it, with only `column = $n`, `column = 'literal'` or `column IS [NOT] NULL` terms joined by `AND`) or an `Update*` method. A bulk or sweeper `UPDATE` may match no row and passes. So does one by `id` alone inside a transaction, one whose `id` comes from a row already read (unless it moves that row on: `SET status = 'accepted' … AND status = 'pending'`), one that sets what its `WHERE` says is still unset, and one that only empties columns (`SET claimed_at = NULL`, but not `deleted_at`, which brings the row back). A value built from a transaction (`q := querier{tx: tx}`) counts as one. An update by version or by a one-time token (`used_at IS NULL`) is reported everywhere: no row means that someone else was first. Deletes are left out: a delete that matches no row is usually the wanted, idempotent result.
