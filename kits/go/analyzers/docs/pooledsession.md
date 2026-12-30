# pooledsession

Leave no setting, lock, temporary table or `LISTEN` behind on a connection of the pool.

**Severity:** 🟠 High · **Stack:** Databases · **Runs:** Always

## Why

In PostgreSQL, a `SET` without `LOCAL` stays on the connection until it closes. A pool hands that connection to the next request, which then reads the rows of the tenant before it. And `pg_advisory_unlock` on a pool runs on any connection, so the lock stays taken on another one.

## ❌ Bad

```go
import (
	"context"

	"github.com/jackc/pgx/v5/pgxpool"
)

func setTenant(ctx context.Context, pool *pgxpool.Pool, id string) error {
	_, err := pool.Exec(ctx, "SELECT set_config('app.tenant', $1, false)", id)

	return err
}
```

```go
import (
	"context"
	"database/sql"
)

func lock(ctx context.Context, db *sql.DB) error {
	_, err := db.ExecContext(ctx, "SELECT pg_advisory_lock(42)")

	return err
}
```

## ✅ Good

`true` ends the setting with the transaction, and so does `SET LOCAL`:

```go
import (
	"context"

	"github.com/jackc/pgx/v5"
)

func setTenant(ctx context.Context, tx pgx.Tx, id string) error {
	_, err := tx.Exec(ctx, "SELECT set_config('app.tenant', $1, true)", id)

	return err
}
```

```go
import (
	"context"
	"database/sql"
)

func lock(ctx context.Context, tx *sql.Tx) error {
	_, err := tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(42)")

	return err
}
```

## Details

**What it reads:** the text of a query on a pool, or in a transaction, whose connection goes back to the pool after it, also one that `Prepare` gets or that a `pgx.Batch` sends there. That text is a constant, or one that the function puts together.

| In the query | Verdict |
| --- | --- |
| `SET name = …`, `SET ROLE`, `SET SESSION …` | 🛑 reported |
| `set_config(…, false)` | 🛑 reported |
| `pg_advisory_lock`, `pg_try_advisory_lock`, `pg_advisory_unlock` and their `_shared` and `_all` | 🛑 reported |
| `LISTEN`, `UNLISTEN` | 🛑 reported: only the connection that ran it hears the messages |
| `CREATE TEMP TABLE` without `ON COMMIT DROP` | 🛑 reported: it is still there for the next one, whose `CREATE` then fails |
| `PREPARE … AS`, `DEALLOCATE` | 🛑 reported: only the connection that ran it knows the statement |
| `SET LOCAL`, `SET TRANSACTION`, `SET CONSTRAINTS`, `set_config(…, true)`, `pg_advisory_xact_lock` | ✅ passes: it ends with the transaction |
| `SET GLOBAL` of MySQL, `RESET`, `NOTIFY` | ✅ passes |

**A connection of your own passes:** `*pgx.Conn`, `*pgxpool.Conn` and `*sql.Conn`, as in `AfterConnect`, a migration that holds its lock on one connection, or a listener. Take the setting back before you release it. It knows `database/sql`, `pgx`, `sqlx`, `bun` and GORM. A query on an interface of your own passes too, because it can be either. So does `database/sql` in a package that imports DuckDB, where most settings are those of the whole database. A temporary table passes in a package that opens SQLite and names no other database, since SQLite has no `ON COMMIT DROP`. One on a pool of `pgx` never does, and a test that opens SQLite doesn't count. A table made `WITHOUT ROWID` passes everywhere, because only SQLite reads that.

### Strict: behind a transaction pooler

PgBouncer in transaction mode, and the poolers of most hosted databases, give your connection to others between two transactions. So there a connection of your own keeps nothing either. Turn this on when the program connects through one:

```sh
coding-kit -pooledsession.strict ./...
```
