// Package queryloop reports a query that a loop sends once for each item of a list.
//
// Each one is a trip to the database, so the time grows with the list: 500 rows wait for 500 answers
// in a row, on one connection. One query with all the keys, or a pgx.Batch, needs one trip.
//
// Only a loop that grows with the data is reported: one over a slice, a map or the rows of another
// query. The query must be the same text each round with another value in it, since that is what one
// query can do for all. As many queries as the code says (a list of three), a query that gets a list
// of its own (a chunk of the keys), another table or another database each round, and a transaction
// for each item pass. So do SQLite, which runs in the program itself, and code that runs once, such as a migration.
package queryloop

import (
	"go/ast"
	"go/token"
	"go/types"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// short is how long a list may be that the code writes out.
const short = 3

var (
	execs = []string{"Exec", "ExecContext"}
	reads = []string{"Query", "QueryContext", "QueryRow", "QueryRowContext"}
	// ofSqlx are the ones that sqlx adds.
	ofSqlx = []string{
		"Get", "GetContext", "Select", "SelectContext", "Queryx", "QueryxContext", "QueryRowx", "QueryRowxContext",
		"NamedExec", "NamedExecContext", "NamedQuery", "NamedQueryContext", "MustExec", "MustExecContext",
	}
	// sqlite names a driver of a database that is a file of the program.
	sqlite = regexp.MustCompile(`^(?:modernc\.org/sqlite|zombiezen\.com/go/sqlite|github\.com/[\w-]+/(?:go-)?sqlite3?)(?:/|$)`)
	// ofSqlite matches what only SQLite reads: its own words, and a ? beside ON CONFLICT, which MySQL doesn't have.
	ofSqlite = regexp.MustCompile(`(?is)\binsert or (?:ignore|replace)\b|\?.*\bon conflict\b`)
	// ofCatalog matches a question about the database itself, and a lock, which has to be taken in order. Tables and
	// columns of the program can start with pg_ too: pg_customer_id.
	ofCatalog = regexp.MustCompile(`(?i)\binformation_schema\b|\bpg_catalog\.|\bto_reg\w+\(|` +
		`\bpg_(?:(?:try_)?advisory_\w+|notify|sleep|(?:cancel|terminate)_backend|get_\w+|\w+_size)\(|` +
		`\bpg_(?:attr\w+|auth\w+|class|constraint|database|depend|description|enum|extension|index(?:es)?|inherits|locks|matviews|` +
		`namespace|partitioned_table|polic(?:y|ies)|proc|publication\w*|replication_\w+|roles|sequences?|settings|shdepend|` +
		`stat_\w+|statio_\w+|subscription\w*|tables|tablespace|trigger|type|user|views)\b`)
	// once names a file or its folder whose code runs one time, when nobody waits for it.
	once = regexp.MustCompile(`(?i)(?:^|[/_-])(?:backfill|migrat\w*|schema|scripts?|seeds?)(?:[/_.-]|$)`)
)

// opensSqlite marks a package that imports a driver of SQLite, so it or its caller works on a file of the program.
// It is a fact, because the types of an imported package don't always list what that one imports.
type opensSqlite struct{}

func (*opensSqlite) AFact() {}

func (*opensSqlite) String() string { return "opensSqlite" }

// Analyzer reports a query that runs once for each item of a list.
var Analyzer = &analysis.Analyzer{
	Name:      "queryloop",
	Doc:       "report a database query that a loop sends once for each item of a list or each row of another query",
	Run:       run,
	FactTypes: []analysis.Fact{new(opensSqlite)},
}

func run(pass *analysis.Pass) (any, error) {
	isLocal := slices.ContainsFunc(pass.Pkg.Imports(), func(imp *types.Package) bool { return sqlite.MatchString(imp.Path()) })
	if isLocal {
		pass.ExportPackageFact(new(opensSqlite))
	}

	isLocal = isLocal || slices.ContainsFunc(pass.Pkg.Imports(), func(imp *types.Package) bool { return pass.ImportPackageFact(imp, new(opensSqlite)) })

	httpreq.Decls(pass, func(s *httpreq.Scope) {
		file := pass.Fset.Position(s.Decl.Pos()).Filename
		if once.MatchString(filepath.Base(filepath.Dir(file)) + "/" + filepath.Base(file)) {
			return
		}

		ast.PreorderStack(s.Decl, nil, func(n ast.Node, stack []ast.Node) bool {
			call, ok := n.(*ast.CallExpr)
			if !ok {
				return true
			}

			sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr)
			if !ok || !isQuery(s.Info, sel, call) || isApart(s, call, isLocal) || isRetried(s, call, stack) {
				return true
			}

			if slices.ContainsFunc(s.LoopsAround(call, stack), func(loop ast.Node) bool { return grows(s, loop) && isForItem(s, loop, sel, call) }) {
				pass.Reportf(call.Pos(), "%s runs once for each round of this loop: send all the keys in one query, such as WHERE id = ANY($1), "+
					"or queue the statements in a pgx.Batch", sel.Sel.Name)
			}

			return true
		})
	})

	return nil, nil
}

// isQuery reports a method that sends a query: of database/sql, pgx, sqlx, an interface over one of them, or sqlc's Queries.
func isQuery(info *types.Info, sel *ast.SelectorExpr, call *ast.CallExpr) bool {
	fn, name := typeutil.CalleeFunc(info, call), sel.Sel.Name
	if fn == nil {
		return false
	}

	isOfSqlx := fn.Pkg() != nil && fn.Pkg().Path() == "github.com/jmoiron/sqlx" && slices.Contains(ofSqlx, name)
	if fn.Signature().Recv() == nil {
		return isOfSqlx // its functions get the database as an argument
	}

	t := info.TypeOf(sel.X)
	if slices.Contains(execs, name) || slices.Contains(reads, name) {
		return takesSQL(t, execs) && takesSQL(t, reads)
	}

	if isOfSqlx {
		return true
	}

	owner := typeutil.TypeName(t)

	return (owner == "Queries" || owner == "Querier") && len(call.Args) > 1 && isContext(info.TypeOf(call.Args[0]))
}

// isApart reports a query that no loop over data sends, or that never leaves the program. A package that
// knows SQLite sends a text with $1 to PostgreSQL.
func isApart(s *httpreq.Scope, call *ast.CallExpr, isLocal bool) bool {
	isPostgres := false

	for _, arg := range call.Args {
		for _, e := range s.Held(arg) {
			text := s.Text(e)
			if ofSqlite.MatchString(text) || ofCatalog.MatchString(text) {
				return true
			}

			isPostgres = isPostgres || strings.Contains(text, "$1")
		}
	}

	return isLocal && !isPostgres
}

// isRetried reports a statement that ends the loop once it has worked, so each round is another try at the same thing:
//
//	if _, err := db.Exec(query, attempt, id); err == nil { return nil }
//
// A loop that reads until it finds a row asks for each key.
func isRetried(s *httpreq.Scope, call *ast.CallExpr, stack []ast.Node) bool {
	if name := typeutil.UsedIdent(call.Fun).Name; !strings.Contains(name, "Exec") || len(stack) < 2 {
		return false
	}

	stmt, ok := stack[len(stack)-1].(*ast.AssignStmt)
	if !ok {
		return false
	}

	next, _ := stack[len(stack)-2].(*ast.IfStmt)
	if block, ok := stack[len(stack)-2].(*ast.BlockStmt); ok {
		if i := slices.Index(block.List, ast.Stmt(stmt)); i+1 < len(block.List) {
			next, _ = block.List[i+1].(*ast.IfStmt)
		}
	}

	if next == nil || !httpreq.Leaves(next.Body.List) {
		return false
	}

	last, isBranch := next.Body.List[len(next.Body.List)-1].(*ast.BranchStmt)
	if isBranch && last.Tok == token.CONTINUE {
		return false
	}

	return httpreq.Fact{Cond: next.Cond, Is: true}.Says(func(f httpreq.Fact) bool {
		asks, ok := f.Cond.(*ast.BinaryExpr)

		return ok && f.Is == (asks.Op == token.EQL) && s.Info.Types[asks.Y].IsNil() && s.ErrorOf(asks.X) == call
	})
}

// takesSQL reports whether t has one of the methods, with the text of a query as its first argument or right after the context.
// A sandbox has an Exec too, and a search index a Query, but neither has both.
func takesSQL(t types.Type, names []string) bool {
	return slices.ContainsFunc(names, func(name string) bool {
		obj, _, _ := types.LookupFieldOrMethod(t, true, nil, name)

		fn, ok := obj.(*types.Func)
		if !ok {
			return false
		}

		params := slices.Collect(fn.Signature().Params().Variables())
		if len(params) > 0 && isContext(params[0].Type()) {
			params = params[1:]
		}

		return len(params) > 0 && types.Identical(params[0].Type(), types.Typ[types.String])
	})
}

func isContext(t types.Type) bool { return typeutil.IsNamedType(t, "context", "Context") }

// grows reports a loop that has as many rounds as a list has items, or a query rows.
func grows(s *httpreq.Scope, loop ast.Node) bool {
	switch loop := loop.(type) {
	case *ast.RangeStmt:
		return isLongList(s, loop.X)
	case *ast.ForStmt:
		if isNextRow(s, loop.Cond) {
			return true
		}

		if _, isOneByOne := loop.Post.(*ast.IncDecStmt); !isOneByOne {
			return false // i += 500 goes on with the next 500
		}

		return countsItems(s, loop.Cond) || countsItems(s, loop.Init)
	}

	return false
}

// isLongList reports a list of the data: a slice, a map, or slices.Values and maps.Keys of one. A channel hands on
// one value at a time, so there are no keys to ask for, and a list of lists has many keys in each.
func isLongList(s *httpreq.Scope, list ast.Expr) bool {
	if s.Always(list, func(e ast.Expr) bool { return isShort(s, list, e) }) {
		return false
	}

	t := s.Info.TypeOf(list)
	if ptr, ok := typeutil.Under[*types.Pointer](t); ok {
		t = ptr.Elem()
	}

	switch u := t.Underlying().(type) {
	case *types.Slice:
		return !isList(u.Elem())
	case *types.Array:
		return u.Len() > short && !isList(u.Elem())
	case *types.Map:
		return true
	case *types.Basic:
		return countsItems(s, &ast.ExprStmt{X: list})
	case *types.Signature:
		call, ok := ast.Unparen(list).(*ast.CallExpr)
		fn := typeutil.CalleeFunc(s.Info, call)

		return ok && fn != nil && fn.Pkg() != nil && slices.Contains([]string{"maps", "slices"}, fn.Pkg().Path()) &&
			fn.Name() != "Chunk" && len(call.Args) == 1 && isLongList(s, call.Args[0])
	}

	return false
}

// isShort reports whether list holds a few items that the code writes out, when it was given held. For the variable of
// a loop that is the list of all its values: chunk in for _, chunk := range [][]int64{{1, 2}, {3}}.
func isShort(s *httpreq.Scope, list, held ast.Expr) bool {
	t := s.Info.TypeOf(held)
	lit, isWritten := ast.Unparen(held).(*ast.CompositeLit)

	if !types.Identical(t.Underlying(), s.Info.TypeOf(list).Underlying()) {
		return isWritten && isList(t) && !slices.ContainsFunc(lit.Elts, func(item ast.Expr) bool {
			if pair, ok := item.(*ast.KeyValueExpr); ok {
				item = pair.Value
			}

			_, isWritten := ast.Unparen(item).(*ast.CompositeLit)

			return !isWritten || !isShort(s, item, item)
		})
	}

	if array, ok := typeutil.Under[*types.Array](t); ok {
		return array.Len() <= short
	}

	return isWritten && len(lit.Elts) <= short
}

// countsItems reports len(orders) in the head of a loop, also through n := len(orders).
func countsItems(s *httpreq.Scope, head ast.Node) bool {
	if head == nil {
		return false
	}

	for n := range ast.Preorder(head) {
		e, ok := n.(ast.Expr)
		if ok && isLen(s, e) || s.Var(e) != nil && slices.ContainsFunc(s.Held(e), func(held ast.Expr) bool { return isLen(s, held) }) {
			return true
		}
	}

	return false
}

func isLen(s *httpreq.Scope, e ast.Expr) bool {
	call, ok := ast.Unparen(e).(*ast.CallExpr)
	if !ok || len(call.Args) != 1 {
		return false
	}

	id, ok := ast.Unparen(call.Fun).(*ast.Ident)

	return ok && s.Info.Uses[id] == types.Universe.Lookup("len") && isLongList(s, call.Args[0])
}

// isNextRow reports for rows.Next().
func isNextRow(s *httpreq.Scope, cond ast.Expr) bool {
	call, ok := ast.Unparen(cond).(*ast.CallExpr)
	if !ok {
		return false
	}

	sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr)

	return ok && sel.Sel.Name == "Next" && typeutil.HasMethod(s.Info.TypeOf(sel.X), "Scan")
}

// isForItem reports a query that is the same text on the same database each round, with a value of the item in it.
func isForItem(s *httpreq.Scope, loop ast.Node, sel *ast.SelectorExpr, call *ast.CallExpr) bool {
	if changes(s, loop, sel.X) {
		return false
	}

	hasItem, isFunc := false, typeutil.CalleeFunc(s.Info, call).Signature().Recv() == nil

	for i, arg := range call.Args {
		t := s.Info.TypeOf(arg)
		if isContext(t) {
			continue
		}

		if isList(t) || call.Ellipsis.IsValid() && i == len(call.Args)-1 {
			return false
		}

		if !changes(s, loop, arg) {
			continue
		}

		if isFunc && (i == 0 || i == 1 && isContext(s.Info.TypeOf(call.Args[0]))) {
			return false // another database: sqlx.Get(shard, &name, query, id)
		}

		if isText(s.Info, call, i) && !s.Always(arg, func(e ast.Expr) bool { return s.Info.Types[e].Value != nil }) {
			return false // another query: "ANALYZE " + table
		}

		hasItem = hasItem || !isText(s.Info, call, i) && !isTarget(arg)
	}

	return hasItem
}

// isText reports the argument that is the text of the query: the first string. sqlc's methods have none.
func isText(info *types.Info, call *ast.CallExpr, i int) bool {
	fn := typeutil.CalleeFunc(info, call)
	if !slices.Contains(slices.Concat(execs, reads, ofSqlx), fn.Name()) {
		return false
	}

	params := slices.Collect(fn.Signature().Params().Variables())

	return i == slices.IndexFunc(params, func(v *types.Var) bool { return types.Identical(v.Type(), types.Typ[types.String]) })
}

// isTarget reports the &name that sqlx's Get fills.
func isTarget(arg ast.Expr) bool {
	addr, ok := ast.Unparen(arg).(*ast.UnaryExpr)

	return ok && addr.Op == token.AND
}

// changes reports whether the loop gives something in e another value each round.
func changes(s *httpreq.Scope, loop ast.Node, e ast.Expr) bool {
	for n := range ast.Preorder(e) {
		id, ok := n.(*ast.Ident)
		if !ok {
			continue
		}

		if v, ok := s.Info.Uses[id].(*types.Var); ok && !v.IsField() && s.Sets(loop, v) {
			return true
		}
	}

	return false
}

// isList reports a value that holds many keys. Bytes are one.
func isList(t types.Type) bool {
	var item types.Type

	switch u := t.Underlying().(type) {
	case *types.Slice:
		item = u.Elem()
	case *types.Array:
		item = u.Elem()
	default:
		return false
	}

	basic, ok := typeutil.Under[*types.Basic](item)

	return !ok || basic.Kind() != types.Byte
}
