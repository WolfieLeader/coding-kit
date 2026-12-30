// Package pooledsession reports a query that leaves something behind on a
// connection of a pool.
//
// In PostgreSQL a SET without LOCAL, set_config(…, false), an advisory lock that
// isn't a transaction's, a temporary table, PREPARE and LISTEN belong to the
// connection, and not to the call or the transaction that ran them. A *sql.DB and a *pgxpool.Pool hand that
// connection to someone else next: the next request reads the rows of this tenant,
// and pg_advisory_unlock runs on a connection that never held the lock.
//
// Reported are a query on a pool, and one in a transaction, whose connection goes
// back to the pool after it. A connection that the code holds, *pgx.Conn,
// *pgxpool.Conn or *sql.Conn, may keep its settings, as in AfterConnect. Behind a
// transaction pooler such as PgBouncer it may not, and the flag strict reports it too.
package pooledsession

import (
	"go/ast"
	"go/token"
	"go/types"
	"regexp"
	"slices"
	"strings"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports what a query leaves on a pool's connection. With its flag strict, it also reports a query
// on a connection that the code holds.
var Analyzer = newAnalyzer()

func newAnalyzer() *analysis.Analyzer {
	a := &analysis.Analyzer{
		Name: "pooledsession",
		Doc:  "report SET without LOCAL, set_config(…, false), session advisory locks, temporary tables, PREPARE and LISTEN on a pool or in a transaction",
	}
	strict := a.Flags.Bool("strict", false, "also report them on a connection that the code holds, for a program behind a transaction pooler such as PgBouncer")
	a.Run = func(pass *analysis.Pass) (any, error) {
		httpreq.Decls(pass, func(s *httpreq.Scope) { check(pass, s, *strict) })

		return nil, nil
	}

	return a
}

// owner is a type that runs queries.
type owner struct{ path, name string }

var (
	// pooled are the pools, and the transactions, whose connection goes back to one.
	pooled = []owner{
		{"database/sql", "DB"},
		{"database/sql", "Tx"},
		{"github.com/jackc/pgx/v5/pgxpool", "Pool"},
		{"github.com/jackc/pgx/v5/pgxpool", "Tx"},
		{"github.com/jackc/pgx/v5", "Tx"},
		{"github.com/jmoiron/sqlx", "DB"},
		{"github.com/jmoiron/sqlx", "Tx"},
		{"gorm.io/gorm", "DB"},
		{"github.com/uptrace/bun", "DB"},
		{"github.com/uptrace/bun", "Tx"},
	}
	// held are one connection.
	held = []owner{
		{"database/sql", "Conn"},
		{"github.com/jackc/pgx/v5", "Conn"},
		{"github.com/jackc/pgx/v5/pgxpool", "Conn"},
		{"github.com/jmoiron/sqlx", "Conn"},
		{"github.com/uptrace/bun", "Conn"},
	}
)

const (
	goesBack = "stays on the connection when it goes back to the pool, and the next one to use it gets it"
	isShared = "stays on a connection that others get next"

	tempTableName = "temporary table"
)

// states are what belongs to a connection: how to find it in a query, what to call it, and what to write instead.
var states = []struct {
	is       func(query string) bool
	what     string
	instead  string
	isListen bool
}{
	{is: setsSession, what: "SET", instead: "use SET LOCAL in a transaction"},
	{
		is:   regexp.MustCompile(`(?i)\bset_config\s*\((?:[^()']|'[^']*'|\([^()]*\))*,\s*(?:false|'f(?:alse)?')\s*(?:::\s*bool(?:ean)?\s*)?\)`).MatchString,
		what: "set_config(…, false)", instead: "pass true, in a transaction",
	},
	{
		is:   regexp.MustCompile(`(?i)\bpg_(?:try_)?advisory_(?:un)?lock(?:_shared|_all)?\s*\(`).MatchString,
		what: "lock", instead: "use pg_advisory_xact_lock, which ends with the transaction",
	},
	{is: makesTable, what: tempTableName, instead: "make it with ON COMMIT DROP, in a transaction"},
	{
		is:   regexp.MustCompile(`(?i)(?:^|;)\s*(?:PREPARE\s+["\w?]+\s*(?:\(|(?:AS|FROM)\b)|DEALLOCATE\s+["\w?])`).MatchString,
		what: "prepared statement", instead: "let the driver prepare it",
	},
	{is: regexp.MustCompile(`(?i)(?:^|;)\s*(?:UN)?LISTEN\s+["\w*?]`).MatchString, isListen: true},
}

func check(pass *analysis.Pass, s *httpreq.Scope, isStrict bool) {
	// Any driver can stand behind database/sql, and in DuckDB most settings are those of the whole database.
	isDuckDB := slices.ContainsFunc(pass.Pkg.Imports(), func(p *types.Package) bool { return strings.Contains(p.Path(), "duckdb") })

	for call, fn := range s.Calls {
		isPgx := fn.Pkg() != nil && strings.HasPrefix(fn.Pkg().Path(), "github.com/jackc/pgx/")
		if isDuckDB && !isPgx {
			continue
		}

		isPooled := isOwnedBy(fn, pooled)
		isHeld := isOwnedBy(fn, held)

		if typeutil.IsMethod(fn, "github.com/jackc/pgx/v5", "Batch", "Queue") {
			isPooled, isHeld = sentOn(s, call)
		}

		if !isPooled && (!isStrict || !isHeld) {
			continue
		}

		params := fn.Signature().Params()

		var queries []string

		// The last one is the query: pgx has Prepare(ctx, name, sql).
		for i := range min(len(call.Args), params.Len()) {
			if basic, ok := typeutil.Under[*types.Basic](params.At(i).Type()); ok && basic.Info()&types.IsString != 0 {
				queries = texts(s, call.Args[i], map[*types.Var]bool{})
			}
		}

		for i, query := range queries {
			queries[i] = bare(query)
		}

		for _, state := range states {
			if !slices.ContainsFunc(queries, state.is) || state.what == tempTableName && !isPgx && opensOnlySqlite(pass) {
				continue
			}

			switch {
			case state.isListen && isPooled:
				pass.Reportf(call.Pos(), "LISTEN hears only on the connection that ran it, and this one goes back to the pool: "+
					"use a connection of its own, and wait for the messages on it")
			case state.isListen:
				pass.Reportf(call.Pos(), "behind a transaction pooler, LISTEN hears nothing, because the pooler gives the connection to others: connect past the pooler")
			case isPooled:
				pass.Reportf(call.Pos(), "this %s %s: %s, or hold one connection for all of it", state.what, goesBack, state.instead)
			default:
				pass.Reportf(call.Pos(), "behind a transaction pooler, this %s %s: %s, or connect past the pooler", state.what, isShared, state.instead)
			}

			break
		}
	}
}

// drivers finds the kind of database in the import path of a driver, or in the name that sql.Open gets for one.
var drivers = regexp.MustCompile(`^"(?:[^" ]*[/-])?(sqlite3?|pgx|pq|postgres(?:ql)?|cockroach(?:db)?|mysql|mariadb|mssql|sqlserver|oracle|godror)(?:/[^" ]*)?"$`)

// opensOnlySqlite reports a package that names SQLite and no other database. SQLite has no ON COMMIT DROP: the code
// there drops its temporary tables by hand. What a test opens says nothing of the package.
func opensOnlySqlite(pass *analysis.Pass) bool {
	hasSqlite, hasOther := false, false

	for _, f := range pass.Files {
		if typeutil.IsTestFile(pass, f) {
			continue
		}

		ast.Inspect(f, func(n ast.Node) bool {
			if lit, ok := n.(*ast.BasicLit); ok {
				if found := drivers.FindStringSubmatch(lit.Value); found != nil {
					isSqlite := strings.HasPrefix(found[1], "sqlite")
					hasSqlite, hasOther = hasSqlite || isSqlite, hasOther || !isSqlite
				}
			}

			return true
		})
	}

	return hasSqlite && !hasOther
}

// sentOn says where the declaration sends the batch that queue adds to: on a pool or in a transaction, or on a
// connection that the code holds. A batch that another function sends can go to either.
func sentOn(s *httpreq.Scope, queue *ast.CallExpr) (isPooled, isHeld bool) {
	batchOf := func(e ast.Expr) *types.Var {
		if addr, ok := ast.Unparen(e).(*ast.UnaryExpr); ok {
			e = addr.X
		}

		return s.Var(e)
	}

	sel, ok := ast.Unparen(queue.Fun).(*ast.SelectorExpr)
	if !ok || batchOf(sel.X) == nil {
		return false, false
	}

	for call, fn := range s.Calls {
		if fn.Name() == "SendBatch" && slices.ContainsFunc(call.Args, func(e ast.Expr) bool { return batchOf(e) == batchOf(sel.X) }) {
			isPooled, isHeld = isPooled || isOwnedBy(fn, pooled), isHeld || isOwnedBy(fn, held)
		}
	}

	return isPooled, isHeld
}

func isOwnedBy(fn *types.Func, owners []owner) bool {
	recv := fn.Signature().Recv()

	return recv != nil && slices.ContainsFunc(owners, func(o owner) bool { return typeutil.IsNamedOrPtr(recv.Type(), o.path, o.name) })
}

var verb = regexp.MustCompile(`%[-+# 0]*[\d.]*[a-zA-Z]`)

// texts returns what e can be, with a ? for each part that the code here doesn't show.
func texts(s *httpreq.Scope, e ast.Expr, seen map[*types.Var]bool) []string {
	if text := s.Text(e); text != "" {
		return []string{text}
	}

	switch e := ast.Unparen(e).(type) {
	case *ast.Ident:
		v := s.Var(e)
		if v == nil || seen[v] {
			break
		}

		seen[v] = true

		var all []string
		for _, given := range s.Held(e) {
			all = append(all, texts(s, given, seen)...)
		}

		if len(all) > 0 {
			return all
		}
	case *ast.BinaryExpr:
		if e.Op != token.ADD {
			break
		}

		var all []string

		ends := texts(s, e.Y, seen)
		for _, start := range texts(s, e.X, seen) {
			for _, end := range ends {
				all = append(all, start+end)
			}
		}

		return all
	case *ast.CallExpr:
		if fn := typeutil.CalleeFunc(s.Info, e); typeutil.IsFunc(fn, "fmt", "Sprintf") && !e.Ellipsis.IsValid() {
			return []string{verb.ReplaceAllString(s.Text(e.Args[0]), "?")}
		}
	}

	return []string{"?"}
}

var (
	isFalse = regexp.MustCompile(`(?i)^'f(?:alse)?'$`)
	// skipped starts with what a query doesn't run: a comment, a text, or the body of a function. A name between double
	// quotes comes with them, because a quote in it opens nothing.
	skipped = regexp.MustCompile(`^(?:--[^\n]*|(?s:/\*.*?\*/)|[eE]'(?:''|\\(?s:.)|[^'\\])*'|'(?:''|[^'])*'|"[^"]*")`)
	dollar  = regexp.MustCompile(`^\$(?:[A-Za-z_]\w*)?\$`)
	word    = regexp.MustCompile(`^[\w$]+`)
)

// bare returns a query without its comments, and without what stands in its texts and in the bodies of its functions.
// It reads from left to right, so $$ in a comment or a text opens nothing.
func bare(query string) string {
	var b strings.Builder

	for query != "" {
		part := skipped.FindString(query)
		tag := dollar.FindString(query)

		switch _, rest, isClosed := strings.Cut(query[len(tag):], tag); {
		case tag != "" && isClosed:
			part = query[:len(query)-len(rest)]
			b.WriteString("''")
		case strings.HasPrefix(part, "--"), strings.HasPrefix(part, "/*"):
			b.WriteByte(' ')
		case strings.HasPrefix(part, `"`):
			b.WriteString(`""`)
		case isFalse.MatchString(part):
			b.WriteString(part)
		case part != "":
			b.WriteString("''")
		default:
			// The $ in a$b$ belongs to the name.
			if part = word.FindString(query); part == "" || tag != "" {
				part = query[:1]
			}

			b.WriteString(part)
		}

		query = query[len(part):]
	}

	return b.String()
}

var set = regexp.MustCompile(`(?i)(?:^|;)\s*SET\s+(["\w?]+)`)

// setsSession reports a statement SET that outlives the transaction, and isn't the whole server's.
func setsSession(query string) bool {
	return slices.ContainsFunc(set.FindAllStringSubmatch(query, -1), func(found []string) bool {
		return !slices.Contains([]string{"LOCAL", "TRANSACTION", "CONSTRAINTS", "GLOBAL", "PERSIST", "PERSIST_ONLY"}, strings.ToUpper(found[1]))
	})
}

var (
	tempTable = regexp.MustCompile(`(?i)(?:^|;)\s*CREATE\s+(?:LOCAL\s+|GLOBAL\s+)?TEMP(?:ORARY)?\s+TABLE\b[^;]*`)
	// Only SQLite reads WITHOUT ROWID, and it has no ON COMMIT DROP.
	dropped = regexp.MustCompile(`(?i)\b(?:ON\s+COMMIT\s+DROP|WITHOUT\s+ROWID)\b`)
)

// makesTable reports a temporary table that outlives the transaction.
func makesTable(query string) bool {
	return slices.ContainsFunc(tempTable.FindAllString(query, -1), func(found string) bool { return !dropped.MatchString(found) })
}
