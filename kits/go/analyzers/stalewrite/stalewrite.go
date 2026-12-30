// Package stalewrite reports an UPDATE that counts on a value read earlier:
//
//	db.QueryRow(ctx, "SELECT balance FROM accounts WHERE id = $1", id).Scan(&balance)
//	db.Exec(ctx, "UPDATE accounts SET balance = $1 WHERE id = $2", balance-amount, id)
//
// Two requests at once read the same balance, and one of the two changes is
// lost. The same holds for a query that sqlc wrote, when its parameters repeat
// a field with something added, UpdateAccountParams{Balance: account.Balance - amount},
// and for db.Save(&account) of GORM. It follows a variable (next := balance -
// amount), balance -= amount and max(0, balance-amount).
//
// It passes when the same function locks the row (FOR UPDATE, not on a *sql.DB
// or a pool, which lets go of the lock at once) or runs in a stricter isolation
// level, and when the WHERE compares the old value or the row's version, or asks
// whether this worker still holds the row (claimed_by, lease_token). A version
// number itself passes: it is there to be compared. SQLite refuses the second of
// two transactions that read and then write, so a *sql.Tx passes in a package
// that imports its driver.
package stalewrite

import (
	"go/ast"
	"go/token"
	"go/types"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

const gormPath = "gorm.io/gorm"

var (
	update  = regexp.MustCompile(`(?is)^\s*(?:--[^\n]*\n\s*|/\*.*?\*/\s*)*UPDATE\s`)
	selects = regexp.MustCompile(`(?is)^\s*(?:--[^\n]*\n\s*|/\*.*?\*/\s*)*(?:SELECT|WITH)\s`)
	where   = regexp.MustCompile(`(?i)\bWHERE\b`)
	// adds stands before a place that the database adds to what is there by then: SET place = place + $1.
	adds   = regexp.MustCompile(`[+-]\s*$`)
	places = regexp.MustCompile(`\$\d+|\?`)

	// lockText and lockName are how the database makes the second of two writers wait, or refuses it.
	lockText = regexp.MustCompile(`(?is)(?:^|\bSELECT\b.*\bFROM\b.*)\s*\bFOR\s+(?:NO\s+KEY\s+)?UPDATE\b|\bISOLATION\s+LEVEL\s+(?:SERIALIZABLE|REPEATABLE\s+READ)\b|\bpg_\w*advisory_\w*lock`)
	lockName = regexp.MustCompile(`^(?i:find|get|load|lock|read|select).*For(?:NoKey)?Update$|^(?:Level)?(?:Serializable|RepeatableRead)$|(?i:advisory(?:xact)?lock)`)
	comments = regexp.MustCompile(`(?s)--[^\n]*|/\*.*?\*/`)
	// logs names a function that writes a line for a person.
	logs = regexp.MustCompile(`^(?:Debug|Error|Fatal|Info|Log|Msg|Panic|Print|Trace|Warn)`)
	// checked is an UPDATE that asks whether the row is still the same, or still held by this worker.
	checked = regexp.MustCompile(`(?is)\bWHERE\b.*\b(?:claimed\w*|lease_(?:by|expires\w*|holder|owner|token|until)|locked_by|revision|updated_at|version)\s*[=<>]`)
	runs    = regexp.MustCompile(`^(?:Exec|Query|QueryRow|Queue)(?:Context)?$`)
	params  = regexp.MustCompile(`^(?:Set|Update)\w*Params$`)
	version = regexp.MustCompile(`(?i)^(?:lock_?version|revision|version)`)
	// fills names a function that makes a value from the rows of a query.
	fills = regexp.MustCompile(`^(?:Collect\w*Rows?|First|Find|Get|Last|Scan\w*|Take)$`)

	// inputWords name what the caller sent: req.Balance - 1 was read from no row.
	inputWords = []string{"args", "body", "form", "in", "input", "params", "payload", "req", "request"}
)

// Analyzer reports an UPDATE that counts on a value read earlier.
var Analyzer = &analysis.Analyzer{
	Name: "stalewrite",
	Doc:  "report an UPDATE that counts on a value read earlier, so that one of two requests at once is lost",
	Run:  run,
}

func run(pass *analysis.Pass) (any, error) {
	usesSQLite := slices.ContainsFunc(pass.Pkg.Imports(), func(p *types.Package) bool { return strings.Contains(p.Path(), "sqlite") })

	httpreq.Decls(pass, func(s *httpreq.Scope) {
		w := write{s, readRows(s), steps(s), usesSQLite}
		reported := map[ast.Expr]bool{} // one sum can be written twice

		ast.Inspect(s.Decl, func(n ast.Node) bool {
			var stale ast.Expr

			switch n := n.(type) {
			case *ast.CallExpr:
				if stale = w.staleArg(n); stale == nil {
					stale = w.staleRow(n)
				}
			case *ast.CompositeLit:
				stale = w.staleField(n)
			}

			if stale != nil && !reported[stale] && !w.locks(n) {
				reported[stale] = true
				pass.Reportf(stale.Pos(), "%s was read before this write: two requests at once read the same value, and one of the changes is lost. "+
					"Let the database count, as in SET balance = balance - $1, or lock the row with SELECT … FOR UPDATE in the same transaction", types.ExprString(stale))
			}

			return true
		})
	})

	return nil, nil
}

// write looks for old values in what one declaration writes.
type write struct {
	*httpreq.Scope

	read  map[types.Object]bool // filled by a query
	steps []step                // changed in place: balance in balance -= amount

	usesSQLite bool
}

type step struct {
	name string
	expr ast.Expr
}

// steps returns the variables and fields that the declaration adds to or takes
// from: a -= b, a++ and a = a - b.
func steps(s *httpreq.Scope) []step {
	var changed []step

	for n := range ast.Preorder(s.Decl) {
		switch n := n.(type) {
		case *ast.AssignStmt:
			for i, to := range n.Lhs {
				name := types.ExprString(to)
				if n.Tok == token.ADD_ASSIGN || n.Tok == token.SUB_ASSIGN || len(n.Rhs) == len(n.Lhs) && addsTo(n.Rhs[i], name) {
					changed = append(changed, step{name, to})
				}
			}
		case *ast.IncDecStmt:
			changed = append(changed, step{types.ExprString(n.X), n.X})
		}
	}

	return changed
}

// addsTo reports name - b, and name - b - c.
func addsTo(e ast.Expr, name string) bool {
	sum, ok := ast.Unparen(e).(*ast.BinaryExpr)

	return ok && (sum.Op == token.ADD || sum.Op == token.SUB) &&
		(types.ExprString(sum.X) == name || types.ExprString(sum.Y) == name || addsTo(sum.X, name))
}

// readRows returns the variables that a query fills: Scan(&balance), and
// db.Get(&account, "SELECT …") and db.First(&account, id). A pointer without the &
// can be only what the call reads for, as in limits.Get(ctx, order).
func readRows(s *httpreq.Scope) map[types.Object]bool {
	read := map[types.Object]bool{}

	for call, fn := range s.Calls {
		isQuery := slices.ContainsFunc(call.Args, func(e ast.Expr) bool { return selects.MatchString(s.Text(e)) })
		if fn.Signature().Recv() == nil && !isQuery || !fills.MatchString(fn.Name()) && !isQuery {
			continue
		}

		for _, arg := range call.Args {
			_, isAddress := ast.Unparen(arg).(*ast.UnaryExpr)
			if obj := root(s, pointed(s.Info, arg)); obj != nil && (isAddress || isQuery || typeutil.IsMethod(fn, gormPath, "DB", fn.Name())) {
				read[obj] = true
			}
		}
	}

	return read
}

// pointed returns the account of &account, and a variable that is a pointer itself,
// and nil for -balance and !ok.
func pointed(info *types.Info, e ast.Expr) ast.Expr {
	switch e := ast.Unparen(e).(type) {
	case *ast.UnaryExpr:
		if e.Op == token.AND {
			return e.X
		}
	case *ast.Ident:
		if _, ok := typeutil.Under[*types.Pointer](info.TypeOf(e)); ok {
			return e
		}
	}

	return nil
}

// isRow reports a variable that a query filled, or that was made from its rows:
// account, err := pgx.CollectOneRow(rows, …).
func (w write) isRow(e ast.Expr) bool {
	obj := root(w.Scope, e)
	if w.read[obj] {
		return true
	}

	v, ok := obj.(*types.Var)

	return ok && slices.ContainsFunc(w.Given(v), func(held ast.Expr) bool {
		call, ok := ast.Unparen(held).(*ast.CallExpr)
		if !ok {
			return false
		}

		fn := typeutil.CalleeFunc(w.Info, call)

		return fn != nil && fn.Pkg() != nil && strings.HasPrefix(fn.Pkg().Path(), "github.com/jackc/pgx") && fills.MatchString(fn.Name())
	})
}

// staleArg returns balance in Exec(ctx, "UPDATE …", balance-amount, id).
func (w write) staleArg(call *ast.CallExpr) ast.Expr {
	fn := typeutil.CalleeFunc(w.Info, call)
	if fn == nil || !runs.MatchString(fn.Name()) || w.usesSQLite && typeutil.IsMethod(fn, "database/sql", "Tx", fn.Name()) {
		return nil
	}

	at := slices.IndexFunc(call.Args, func(e ast.Expr) bool { return update.MatchString(w.Text(e)) })
	if at < 0 || checked.MatchString(w.Text(call.Args[at])) {
		return nil
	}

	text, args := w.Text(call.Args[at]), call.Args[at+1:]

	for i, arg := range args {
		before, isCompared := place(text, i)
		if isCompared || adds.MatchString(before) {
			continue
		}

		old := w.counted(arg, func(e ast.Expr) bool {
			return w.isRow(e) && isNumber(w.Info.TypeOf(e)) && !version.MatchString(lastName(e))
		}, map[ast.Expr]bool{})
		if old == nil {
			continue
		}

		compares := func(j int) bool {
			_, isCompared := place(text, j)
			return isCompared
		}

		if !w.isSent(args, arg, old, compares) {
			return old
		}
	}

	return nil
}

// place returns the text of a query before the place of its argument at i, $1
// or the first ?, and whether it stands in the WHERE.
func place(text string, i int) (string, bool) {
	all := places.FindAllStringIndex(text, -1)

	at := slices.IndexFunc(all, func(p []int) bool { return text[p[0]:p[1]] == "$"+strconv.Itoa(i+1) })
	if at < 0 && i < len(all) && text[all[i][0]] == '?' {
		at = i
	}

	if at < 0 {
		return "", false
	}

	before := text[:all[at][0]]

	return before, where.MatchString(before)
}

// staleRow returns account.Balance after db.First(&account, id), account.Balance -= amount and db.Save(&account).
func (w write) staleRow(call *ast.CallExpr) ast.Expr {
	fn := typeutil.CalleeFunc(w.Info, call)
	if !typeutil.IsMethod(fn, gormPath, "DB", "Save") || len(call.Args) != 1 {
		return nil
	}

	row := root(w.Scope, pointed(w.Info, call.Args[0]))
	if !w.read[row] {
		return nil
	}

	for _, s := range w.steps {
		if s.expr.Pos() < call.Pos() && root(w.Scope, s.expr) == row && !version.MatchString(lastName(s.expr)) {
			return s.expr
		}
	}

	return nil
}

// staleField returns account.Balance in UpdateAccountParams{Balance: account.Balance - amount}.
func (w write) staleField(lit *ast.CompositeLit) ast.Expr {
	if !params.MatchString(typeutil.TypeName(w.Info.TypeOf(lit))) {
		return nil
	}

	for i, e := range lit.Elts {
		kv, ok := e.(*ast.KeyValueExpr)
		if !ok {
			continue
		}

		field := types.ExprString(kv.Key)

		old := w.counted(kv.Value, func(e ast.Expr) bool {
			sel, ok := e.(*ast.SelectorExpr)

			return ok && sel.Sel.Name == field && !version.MatchString(field) && !isInput(w.Info, sel.X) && isNumber(w.Info.TypeOf(e))
		}, map[ast.Expr]bool{})

		values := make([]ast.Expr, len(lit.Elts))
		for j, other := range lit.Elts {
			values[j] = other
			if kv, ok := other.(*ast.KeyValueExpr); ok {
				values[j] = kv.Value
			}
		}

		if old != nil && !w.isSent(values, values[i], old, func(int) bool { return true }) {
			return old
		}
	}

	return nil
}

// isInput reports req in req.Balance, by its name or that of its type.
func isInput(info *types.Info, e ast.Expr) bool {
	words := append(typeutil.Words(lastName(e)), typeutil.Words(typeutil.TypeName(info.TypeOf(e)))...)

	return slices.ContainsFunc(words, func(word string) bool { return slices.Contains(inputWords, word) })
}

// isNumber leaves out a text, which grows with + too: parent.Path + "/" + name.
func isNumber(t types.Type) bool {
	b, ok := typeutil.Under[*types.Basic](t)

	return !ok || b.Info()&types.IsString == 0
}

// counted returns the old value that e adds to or takes from: balance in
// balance - amount, in max(0, balance-amount), in a variable that holds one of
// these, and in balance itself after balance -= amount.
func (w write) counted(e ast.Expr, isOld func(ast.Expr) bool, seen map[ast.Expr]bool) ast.Expr {
	e = w.converted(e)
	if seen[e] {
		return nil
	}

	seen[e] = true

	if isOld(e) && slices.ContainsFunc(w.steps, func(s step) bool { return s.name == types.ExprString(e) }) {
		return e
	}

	var inside []ast.Expr

	switch e := e.(type) {
	case *ast.BinaryExpr:
		if e.Op != token.ADD && e.Op != token.SUB {
			return nil
		}

		for _, side := range []ast.Expr{w.converted(e.X), w.converted(e.Y)} {
			if isOld(side) {
				return side
			}

			inside = append(inside, side)
		}
	case *ast.CallExpr:
		if name, ok := ast.Unparen(e.Fun).(*ast.Ident); ok && (name.Name == "max" || name.Name == "min") {
			inside = e.Args
		}
	case *ast.Ident:
		inside = w.Held(e)
	}

	for _, part := range inside {
		if old := w.counted(part, isOld, seen); old != nil {
			return old
		}
	}

	return nil
}

// converted returns balance of int64(balance).
func (w write) converted(e ast.Expr) ast.Expr {
	e = ast.Unparen(e)
	if call, ok := e.(*ast.CallExpr); ok && len(call.Args) == 1 && w.Info.Types[call.Fun].IsType() {
		return w.converted(call.Args[0])
	}

	return e
}

// isSent reports whether one of the others that the WHERE compares also holds
// old, or the version of its row.
func (w write) isSent(all []ast.Expr, written, old ast.Expr, isCompared func(int) bool) bool {
	text, row := types.ExprString(old), root(w.Scope, old)

	for i, e := range all {
		if e == written || !isCompared(i) {
			continue
		}

		if slices.ContainsFunc(append(w.Held(e), e), func(e ast.Expr) bool {
			// a.Version beside a.Balance says which version of the row was read.
			return version.MatchString(lastName(e)) && row != nil && root(w.Scope, e) == row || types.ExprString(e) == text
		}) {
			return true
		}
	}

	return false
}

// locks reports whether the function around n locks what it reads, or a function
// around that one: a closure beside it says nothing. A text counts when a call
// before n gets it, and that call writes no log.
func (w write) locks(n ast.Node) bool {
	in := w.Func(n)
	found := false

	ast.Inspect(w.Decl, func(at ast.Node) bool {
		if fn, ok := at.(*ast.FuncLit); ok && !(fn.Pos() <= in.Pos() && in.End() <= fn.End()) {
			return false
		}

		switch at := at.(type) {
		case *ast.CallExpr:
			fn := typeutil.CalleeFunc(w.Info, at)
			if isLog(fn) || w.isPool(at) {
				return false // words about a lock, or a lock that ends with its own statement
			}

			isFormat := fn != nil && fn.Pkg() != nil && fn.Pkg().Path() == "fmt"
			found = found || !isFormat && at.Pos() < n.End() && slices.ContainsFunc(at.Args, func(e ast.Expr) bool { return w.saysLock(e, map[ast.Expr]bool{}) })
		case *ast.Ident:
			found = found || lockName.MatchString(at.Name) || isLocking(w.Info, at)
		}

		return !found
	})

	return found
}

// isLog reports a function that only writes words: slog.Info, logger.Warn, errors.New, fmt.Errorf.
func isLog(fn *types.Func) bool {
	if fn == nil || fn.Pkg() == nil {
		return false
	}

	path := fn.Pkg().Path()

	return path == "errors" || path == "log" || path == "log/slog" || logs.MatchString(fn.Name())
}

// saysLock reports a query in e, or in what a variable in e holds, that locks what it reads.
func (w write) saysLock(e ast.Expr, seen map[ast.Expr]bool) bool {
	for n := range ast.Preorder(e) {
		part, ok := n.(ast.Expr)
		if !ok || seen[part] {
			continue
		}

		seen[part] = true

		if lockText.MatchString(comments.ReplaceAllString(w.Text(part), " ")) {
			return true
		}

		if name, ok := part.(*ast.Ident); ok && typeutil.IsText(w.Info.TypeOf(name)) && slices.ContainsFunc(w.Held(name), func(held ast.Expr) bool { return w.saysLock(held, seen) }) {
			return true
		}
	}

	return false
}

// isPool reports db.QueryRow(…) on a *sql.DB or a pool: each call is a transaction of its own.
func (w write) isPool(call *ast.CallExpr) bool {
	sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr)
	if !ok || !runs.MatchString(sel.Sel.Name) && !fills.MatchString(sel.Sel.Name) {
		return false
	}

	t := w.Info.TypeOf(sel.X)

	return typeutil.IsNamedOrPtr(t, "database/sql", "DB") || typeutil.IsNamedOrPtr(t, "github.com/jmoiron/sqlx", "DB") ||
		typeutil.IsNamedTypeSuffix(t, "pgxpool", "Pool")
}

// isLocking reports clause.Locking{Strength: "UPDATE"} of GORM.
func isLocking(info *types.Info, id *ast.Ident) bool {
	name, ok := info.Uses[id].(*types.TypeName)

	return ok && typeutil.IsNamedType(name.Type(), "gorm.io/gorm/clause", "Locking")
}

// root returns the variable account of account.Balance.
func root(s *httpreq.Scope, e ast.Expr) types.Object {
	for {
		switch x := ast.Unparen(e).(type) {
		case *ast.SelectorExpr:
			e = x.X
		case *ast.Ident:
			return s.Info.ObjectOf(x)
		default:
			return nil
		}
	}
}

func lastName(e ast.Expr) string {
	text := types.ExprString(e)

	return text[strings.LastIndexByte(text, '.')+1:]
}
