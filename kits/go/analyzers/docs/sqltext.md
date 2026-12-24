# sqltext

Build a query from your own constants, and send every value as a parameter.

**Severity:** 🔴 Critical · **Stack:** Databases · **Runs:** Always

## Why

A value pasted into a query can change what the query does: the name `' OR true --` deletes every user. gosec looks for this in `database/sql` alone, and only in the call that runs the query.

## ❌ Bad

```go
import (
	"context"

	"github.com/jackc/pgx/v5"
)

func remove(ctx context.Context, conn *pgx.Conn, name string) error {
	_, err := conn.Exec(ctx, "DELETE FROM users WHERE name = '"+name+"'")

	return err
}
```

The caller names the column to sort by:

```go
import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
)

func sorted(ctx context.Context, conn *pgx.Conn, order string) (pgx.Rows, error) {
	return conn.Query(ctx, fmt.Sprintf("SELECT id FROM users ORDER BY %s", order))
}
```

## ✅ Good

```go
import (
	"context"

	"github.com/jackc/pgx/v5"
)

func remove(ctx context.Context, conn *pgx.Conn, name string) error {
	_, err := conn.Exec(ctx, "DELETE FROM users WHERE name = $1", name)

	return err
}
```

A column can't be a parameter, so pick it from your own list:

```go
import (
	"context"

	"github.com/jackc/pgx/v5"
)

var orders = map[string]string{"name": "name", "newest": "created_at DESC"}

func sorted(ctx context.Context, conn *pgx.Conn, order string) (pgx.Rows, error) {
	column, ok := orders[order]
	if !ok {
		column = "id"
	}

	return conn.Query(ctx, "SELECT id FROM users ORDER BY "+column)
}
```

## Details

It starts at each query of `database/sql`, `pgx` and `sqlx`, and walks back to where the text comes from: through variables, `+=`, `fmt.Sprintf`, `strings.Builder`, `strings.Join`, struct fields, channels, closures, methods, and your own functions, also in another package. It reports the place where a value joins the text, when the value comes from:

- the request: `net/http`, `net/url`, an upload, a field of a Protocol Buffers message, and what a function makes of it: `chi.URLParam(r, "id")`, `c.Query("sort")` in Gin, Echo or Fiber, `io.ReadAll(r.Body)`, a body decoded into a struct or a map;
- a parameter of an exported function, or a field that another package fills in;
- code that it can't see into, such as `rows.Scan(&name)`, a method of an interface or the text of an error, when the value lands between single quotes.

A function that only runs or returns the text of its caller isn't reported. Its callers are.

**These count as yours:**

- constants, numbers, times and IDs made of numbers (`uuid.UUID`), a list or a map of them that you wrote in the code, and a package's own error (`sql.ErrNoRows`);
- a value that the function checked before, up to the next time it is set: `slices.Contains`, a lookup in your own map, a `switch` or an `if x != "a" && x != "b"` that leaves or picks a constant, or a function named `valid…`, `allowed…`, `known…`, `parse…` or `match…` whose answer is used. A check of `parts[0]` says nothing about `parts[1]`, and `url.Parse` and `json.Valid` take a text with a quote in it;
- a name that a function called `quote…`, `escape…` or `…Sanitize` made safe, and `strings.ReplaceAll(x, "'", "''")`;
- settings: the arguments of `New…` and `Open…`, and the fields of a type named `…Config`, `…Options` or `…Settings`, unless you put the request in one.

**It misses** a value behind an interface or a method in a variable (`run := db.Query`) that lands outside quotes, a whole struct printed with `%v`, a `quote…` or `valid…` function that is wrong itself, and a parameter whose name says that it holds SQL (`where`, `query`, `clause`), when no caller in sight fills it with something else.
