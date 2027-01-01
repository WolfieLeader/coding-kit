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

It starts at each query of `database/sql`, `pgx`, `sqlx`, GORM and bun, and walks back to where the text comes from: through variables, `+=`, `fmt.Sprintf`, `strings.Builder`, `strings.Join`, struct fields, channels, closures, methods, and your own functions, also in another package. It reports the place where a value joins the text, when the value comes from:

- the request: `net/http`, `net/url`, an upload, a field of a Protocol Buffers message, and what a function makes of it: `chi.URLParam(r, "id")`, `c.Query("sort")` in Gin, Echo or Fiber, `io.ReadAll(r.Body)`, a body decoded into a struct or a map;
- a parameter of an exported function, or a field that another package fills in;
- code that it can't see into, such as `rows.Scan(&name)`, a method of an interface or the text of an error, when the value lands between single quotes.

A function that only runs or returns the text of its caller isn't reported. Its callers are.

**These count as yours:**

- constants, numbers, times and IDs made of numbers (`uuid.UUID`), a list or a map of them that you wrote in the code, and a package's own error (`sql.ErrNoRows`);
- a value that the function checked before, up to the next time it is set: `slices.Contains`, a lookup in your own map, a function of your own that only looks for the value with `==` in a list that you wrote, such as `listContains(name, names)`, a `switch` or an `if x != "a" && x != "b"` that leaves or picks a constant, or a function named `valid…`, `allowed…`, `known…`, `parse…` or `match…` whose answer is used. A check of `parts[0]` says nothing about `parts[1]`, and `url.Parse` and `json.Valid` take a text with a quote in it;
- a value that its driver quoted, such as `pgx.Identifier{x}.Sanitize()` or `pq.QuoteLiteral(x)`, and one that a function of another package called `quote…` or `escape…` made safe. A function in sight is read instead of believed: `strings.ReplaceAll(x, "'", "''")` counts between single quotes and nowhere else, and `html.EscapeString` is no help in SQL. A driver's quoted text brings its own quotes, so it doesn't count inside another pair. Neither does an escaped text that is cut after it (`safe[:10]` can end in half of a `''`), nor a `strings.NewReplacer` with a pair that isn't constant or that puts a quote back;
- what is left after `noDigit.ReplaceAllString(x, "")`, when the pattern is `[^0-9]+` or like it. Between single quotes, a pattern such as `[^\w.-]+` that leaves no quote is enough. Outside of them a letter is too much, because `WHERE id = ` with `id` after it is each row: quote a column with `pgx.Identifier{x}.Sanitize()`, or look for it in a list;
- settings: the arguments of `New…` and `Open…`, and the fields and the methods with no argument of a type named `…Config`, `…Options` or `…Settings`, unless you put the request in one. A method that returns what the request holds is reported, whatever the name of its type: `store.ParseListOptions(r).OrderBy()`.

**It misses** a value behind an interface or a method in a variable (`run := db.Query`) that lands outside quotes, a whole struct printed with `%v`, a `quote…` function of another package or a `valid…` function that is wrong itself, and a parameter whose name says that it holds SQL (`where`, `query`, `clause`), when no caller in sight fills it with something else.

## Strict: nothing to guess

`coding-kit -sqltext.strict ./...` also asks one question of every query: was its text written in the code? It doesn't ask where another text comes from, so there is nothing to guess. The kit's [`Makefile`](../../templates/Makefile) turns it on.

- **Written in the code** is a constant, a file that `//go:embed` puts in an unexported `string`, and a variable that is only ever given such text, also with `+=` or by a loop over `[]string{"…", "…"}`. Queries compiled by `sqlc` pass as they are.
- **A text that a caller picks**, such as a sort order, is a `query.SQL`, as below. Copy the folder [`templates/query`](../../templates/query) into your project. The compiler refuses a value in it.
- **A wrapper passes** when it is declared with a name, and takes and returns what the driver does: `func Run(ctx context.Context, sql string, args ...any) (pgx.Rows, error)`. The rule holds each of its calls instead. A helper that returns something else takes a `query.SQL`.
- **A function that runs a query isn't passed on**, as in `load(text, db.Prepare)`: who gets it can give it any text. Pass `db`, or an interface with its method.
- **It reports safe code too:** a text that a function returns, or that a struct, a list or an exported variable holds; `sqlx.In` and `Rebind`; and a function of your own that only looks like the driver's, such as `byStatus(ctx context.Context, status string, ids ...any) (pgx.Rows, error)`. With `pgx`, write `id = ANY($1)` and send the list. A project that builds its queries as text can have hundreds of places to change, so start there with the default mode.

**Strict misses:**

- a driver or a query builder other than `database/sql`, `pgx`, `sqlx`, GORM and bun;
- two libraries that the kit's [lint profile](../../picks.yaml) bans: `squirrel`, which runs its own text after `RunWith(db)`, and what only `sqlx` has (`Get`, `Select`, `NamedExec`) behind an interface of your own;
- the inside of a driver: a `pgx.QueuedQuery` or `pgx.TxOptions` that you fill in, a `pgx.QueryRewriter` of your own, `(*sql.Conn).Raw`, `pgproto3`, and `pgconn` behind an interface of your own;
- a library that takes its queries as a list or hides them behind an interface, and an interface with a type parameter in place of the driver's type (`Query(sql string, args ...any) (R, error)`);
- a type of your own that is named `SQL` and takes any text.

It skips tests and generated code. A sort order that passes:

```go
import (
	"context"

	"github.com/jackc/pgx/v5"

	"example.com/app/query"
)

var orders = map[string]query.SQL{"name": query.Text("name"), "newest": query.Text("created_at DESC")}

func sorted(ctx context.Context, conn *pgx.Conn, order string) (pgx.Rows, error) {
	by, ok := orders[order]
	if !ok {
		by = query.Text("id")
	}

	return conn.Query(ctx, query.Join(" ORDER BY ", query.Text("SELECT id FROM users"), by).String())
}
```
