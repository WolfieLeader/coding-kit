// Package pgxrowsaffected reports discarding the CommandTag or sql.Result
// returned by an UPDATE query.
//
// In PostgreSQL, an UPDATE matching zero rows succeeds with nil error.
// Discarding the result with `_, err := ...` hides missing-row bugs and
// stale-version race losses. Only an UPDATE of one row counts: SQL text whose
// WHERE clause is only terms joined by AND, each column = parameter, column =
// literal or column IS [NOT] NULL, which pick one row: a term sets the row's
// own id or uuid to a parameter (WHERE id = $1 AND status = 'pending', WHERE id
// = @id), or its version (WHERE account_id = $1 AND version = $2), or a token
// that a NULL or false column says is unused (WHERE token = $1 AND used_at IS
// NULL). The payment_id of payments is an own id too. An
// Update* method, whose SQL is not in sight, counts too. Another column (WHERE
// user_id = $1) may match many rows, or none. A bulk or sweeper UPDATE (no
// WHERE, WHERE expires_at < now(), id = ANY($1), WHERE status = 'pending') may
// match no row, and that is fine.
//
// Outside a transaction, an UPDATE by id counts when the caller names the row.
// The program found the row itself, so it is there, when the id is a field of a
// value (row.ID, not req.ID, nor one that a Decode or Unmarshal filled in), a
// loop's variable, or one a Scan filled in. Moving that row on from one status
// or state (SET status = 'accepted' WHERE id = $1 AND status = 'pending') counts
// all the same, since another request may have done so. In a transaction only a
// version and an unused token count, since the function has seen the row; one
// that is handed something to run on (q Querier, and not a DB, Pool or Conn) may
// be in one, and so may a value that it built from a transaction. A row that is
// already as the UPDATE leaves it (SET deleted_at = now() WHERE id = $1 AND
// deleted_at IS NULL) is fine too, and so is one that only empties columns (SET
// claimed_at = NULL): a row that is gone holds nothing.
//
// DELETE is left out on purpose: a delete that
// matches no row usually is the result the caller wants (idempotent cleanup,
// logout, expiry), and an agent told to check it returns not-found there.
package pgxrowsaffected

import (
	"go/ast"
	"go/constant"
	"go/token"
	"go/types"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports discarded pgconn.CommandTag or sql.Result on UPDATE writes.
var Analyzer = &analysis.Analyzer{
	Name:     "pgxrowsaffected",
	Doc:      "report discarding CommandTag or sql.Result on UPDATE queries and Update* methods",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		insp.WithStack([]ast.Node{(*ast.File)(nil), (*ast.AssignStmt)(nil)}, func(n ast.Node, push bool, stack []ast.Node) bool {
			if !push {
				return false
			}

			if f, isFile := n.(*ast.File); isFile {
				return !typeutil.IsGenerated(f) && !typeutil.IsTestFile(pass, f)
			}

			if assign, isAssign := n.(*ast.AssignStmt); isAssign {
				checkAssign(pass, assign, stack)
			}

			return true
		})
	})
}

func checkAssign(pass *analysis.Pass, assign *ast.AssignStmt, stack []ast.Node) {
	if len(assign.Lhs) < 2 || len(assign.Rhs) != 1 {
		return
	}

	blank, ok := ast.Unparen(assign.Lhs[0]).(*ast.Ident)
	if !ok || blank.Name != "_" {
		return
	}

	call, ok := ast.Unparen(assign.Rhs[0]).(*ast.CallExpr)
	if !ok {
		return
	}

	resultKind := firstReturnResultKind(pass.TypesInfo, call)
	if resultKind != "" && isUpdateCall(pass.TypesInfo, call, stack) {
		pass.Reportf(blank.Pos(), "discarding %s from UPDATE; check RowsAffected() to detect an update that matched no row", resultKind)
	}
}

func firstReturnResultKind(info *types.Info, call *ast.CallExpr) string {
	results, _ := info.TypeOf(call).(*types.Tuple) // two names take two results
	first := results.At(0).Type()
	switch {
	case typeutil.IsNamedType(first, "database/sql", "Result"):
		return "sql.Result"
	case typeutil.IsNamedTypeSuffix(first, "pgconn", "CommandTag"):
		return "pgconn.CommandTag"
	default:
		return ""
	}
}

func isUpdateCall(info *types.Info, call *ast.CallExpr, stack []ast.Node) bool {
	if fn := typeutil.CalleeFunc(info, call); fn != nil && strings.HasPrefix(fn.Name(), "Update") {
		return true
	}

	for at, arg := range call.Args {
		tv := info.Types[arg]
		if tv.Value == nil || tv.Value.Kind() != constant.String {
			continue
		}

		sql := stripComments(constant.StringVal(tv.Value))
		where := keyedWhereOf(sql)
		if where == "" {
			continue
		}

		if versioned(where) || spendsToken(where) {
			return true
		}

		if inTransaction(info, call, stack) || setsTerm(sql, where, nullTerm) {
			return false
		}

		return setsTerm(sql, where, stateTerm) || !empties(sql) && !foundRow(info, idArg(call.Args[at+1:], sql), stack)
	}

	return false
}

// inTransaction says whether the call may run on a transaction: the value or
// its type is named so (tx, *sql.Tx, transactionQueries), or it is a parameter
// that is no DB, Pool or Conn, or it is built from one.
func inTransaction(info *types.Info, call *ast.CallExpr, stack []ast.Node) bool {
	sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr)
	if !ok {
		return false
	}

	typeName := types.TypeString(info.TypeOf(sel.X), func(*types.Package) string { return "" })
	if id, ok := ast.Unparen(sel.X).(*ast.Ident); ok && !database.MatchString(typeName) {
		if v, ok := info.Uses[id].(*types.Var); ok && (v.Kind() == types.ParamVar || builtFromTx(info, v, stack[1])) {
			return true
		}
	}

	return slices.ContainsFunc(append(typeutil.Words(types.ExprString(sel.X)), typeutil.Words(typeName)...), func(w string) bool {
		return w == "tx" || w == "transaction"
	})
}

// builtFromTx says whether every value of v holds a transaction and no
// database: q := boundQuerier{ctx: ctx, q: tx}.
func builtFromTx(info *types.Info, v *types.Var, decl ast.Node) bool {
	values, fromTx := 0, 0
	set := func(to ast.Expr, value func() bool) {
		part, isPart := to.(*ast.SelectorExpr)
		if isPart {
			to = part.X
		}

		if id, ok := to.(*ast.Ident); ok && info.ObjectOf(id) == v {
			values++

			if !isPart && value() {
				fromTx++
			}
		}
	}

	ast.Inspect(decl, func(n ast.Node) bool {
		switch n := n.(type) {
		case *ast.AssignStmt:
			for i, to := range n.Lhs {
				set(to, func() bool { return len(n.Lhs) == len(n.Rhs) && holdsTx(info, n.Rhs[i]) })
			}
		case *ast.ValueSpec:
			for i, to := range n.Names {
				set(to, func() bool { return len(n.Names) == len(n.Values) && holdsTx(info, n.Values[i]) })
			}
		}

		return true
	})

	return values > 0 && values == fromTx
}

func holdsTx(info *types.Info, value ast.Expr) bool {
	value = ast.Unparen(value)
	if ref, ok := value.(*ast.UnaryExpr); ok && ref.Op == token.AND {
		value = ref.X
	}

	lit, ok := value.(*ast.CompositeLit)
	if !ok {
		return false
	}

	found := false

	for _, elt := range lit.Elts {
		if kv, isKeyed := elt.(*ast.KeyValueExpr); isKeyed {
			elt = kv.Value
		}

		t := info.TypeOf(elt)
		if p, isPtr := types.Unalias(t).(*types.Pointer); isPtr {
			t = p.Elem()
		}

		name := types.TypeString(t, func(*types.Package) string { return "" })
		if database.MatchString(name) {
			return false
		}

		words := typeutil.Words(name)
		found = found || slices.Contains([]string{"tx", "transaction"}, words[len(words)-1])
	}

	return found
}

// empties says whether the UPDATE only sets columns to NULL or ”. A row that
// it brings back (deleted_at = NULL) must be there.
func empties(sql string) bool {
	set := sql[:len(sql)-len(whereStart.FindString(sql))]

	return emptied.MatchString(set) && !broughtBack.MatchString(set)
}

// setsTerm says whether the UPDATE sets a column that a term of its own WHERE
// clause asks about. SET deleted_at = now() WHERE deleted_at IS NULL: a row
// without it is as the UPDATE would leave it. SET status = 'accepted' WHERE
// status = 'pending': one of two requests gets to do that.
func setsTerm(sql, where string, term *regexp.Regexp) bool {
	set := setColumn.FindAllStringSubmatch(sql[:len(sql)-len(whereStart.FindString(sql))], -1)

	return slices.ContainsFunc(term.FindAllStringSubmatch(where, -1), func(m []string) bool {
		return slices.ContainsFunc(set, func(column []string) bool { return strings.EqualFold(column[1], m[1]) })
	})
}

// idArg returns the argument that sets the row's own id, or nil when it is
// named (@id) or not in sight.
func idArg(args []ast.Expr, sql string) ast.Expr {
	m := idParam.FindStringSubmatchIndex(sql)
	if m == nil {
		return nil
	}

	n := strings.Count(strs.ReplaceAllString(sql[:m[1]], "''"), "?") // a "?" takes the next argument
	if m[2] >= 0 {
		n, _ = strconv.Atoi(sql[m[2]:m[3]])
	}

	if n < 1 || n > len(args) {
		return nil
	}

	return ast.Unparen(args[n-1])
}

// foundRow says whether the program found the row that id names: row.ID and
// job.ID, but not req.ID; and a variable that a loop or a Scan(&id) sets.
func foundRow(info *types.Info, id ast.Expr, stack []ast.Node) bool {
	if sel, ok := id.(*ast.SelectorExpr); ok {
		return !callerNamed.MatchString(types.ExprString(sel.X)) && !decoded(info, sel.X, stack)
	}

	name, ok := id.(*ast.Ident)
	if !ok || decoded(info, name, stack) {
		return false
	}

	found := false
	is := func(e ast.Expr) bool {
		other, ok := e.(*ast.Ident)

		return ok && info.ObjectOf(other) == info.ObjectOf(name)
	}

	ast.Inspect(stack[1], func(n ast.Node) bool { // the declaration that holds the call
		switch n := n.(type) {
		case *ast.RangeStmt:
			found = found || is(n.Key) || is(n.Value)
		case *ast.UnaryExpr:
			found = found || n.Op == token.AND && is(n.X)
		}

		return !found
	})

	return found
}

// decoded says whether the program read e from a body: json.NewDecoder(r.Body).Decode(&todo).
func decoded(info *types.Info, e ast.Expr, stack []ast.Node) bool {
	name, ok := ast.Unparen(e).(*ast.Ident)
	if !ok {
		return false
	}

	found := false

	ast.Inspect(stack[1], func(n ast.Node) bool {
		call, isCall := n.(*ast.CallExpr)
		if !isCall {
			return !found
		}

		if fn := typeutil.CalleeFunc(info, call); fn != nil && decoder.MatchString(fn.Name()) {
			found = found || slices.ContainsFunc(call.Args, func(arg ast.Expr) bool {
				if ref, isRef := ast.Unparen(arg).(*ast.UnaryExpr); isRef && ref.Op == token.AND {
					arg = ref.X
				}

				other, isIdent := ast.Unparen(arg).(*ast.Ident)

				return isIdent && info.ObjectOf(other) == info.ObjectOf(name)
			})
		}

		return !found
	})

	return found
}

// A WHERE clause picks one row when it is only terms joined by AND, each a
// column equal to a parameter or a literal, or IS [NOT] NULL, and one term is a
// key: WHERE id = $1 AND status = 'pending'.
const (
	quoted  = `'(?:[^']|'')*'`
	param   = `(?:\$\d+|\?|@\w+)(?:::\w+)?`
	literal = `(?:` + quoted + `|-?\d+(?:\.\d+)?|true|false)(?:::\w+)?`
	column  = `[\w."]+`
	term    = column + `\s*(?:=\s*(?:` + param + `|` + literal + `)|IS\s+(?:NOT\s+)?NULL)`
	start   = `(?:^|[\s.(])"?`
	equals  = `"?\s*=\s*` + param
)

var (
	// keyedWhere matches a statement that ends in such a WHERE clause.
	keyedWhere = regexp.MustCompile(`(?is)\sWHERE\s+(` + term + `(?:\s+AND\s+` + term + `)*)\s*;?\s*$`)
	strs       = regexp.MustCompile(quoted)

	keyedByID = regexp.MustCompile(`(?i)` + start + `(?:id|uuid)` + equals)
	// UPDATE payments ... WHERE payment_id = $1.
	keyedByNamedID = regexp.MustCompile(`(?i)` + start + `(\w+)_id` + equals)
	// WHERE account_id = $1 AND version = $2, in either order.
	keyedByVersion = regexp.MustCompile(`(?i)` + start + `(?:version|revision|\w+_version)` + equals)
	params         = regexp.MustCompile(`=\s*` + param)
	// WHERE token = $1 AND used_at IS NULL.
	keyedByToken = regexp.MustCompile(`(?is)` + start + `(?:\w+_)?(?:token|code|nonce)(?:_hash)?` + equals)
	unused       = regexp.MustCompile(`(?i)\sIS\s+NULL|=\s*false\b`)
	spent        = regexp.MustCompile(`(?i)` + start + `(?:used|accepted|redeemed|claimed|consumed|spent)\w*"?(?:\s+IS\s+NULL|\s*=\s*false\b)`)

	updatedTable = regexp.MustCompile(`(?is)^UPDATE\s+(?:ONLY\s+)?([\w."]+)`)
	idParam      = regexp.MustCompile(`(?is)\sWHERE\b.*?[\s.(]"?(?:id|uuid)"?\s*=\s*(?:\$(\d+)|\?)`)
	// callerNamed matches a value that came with the call: req.ID, input.User.ID.
	callerNamed = regexp.MustCompile(`(?i)^(?:req|request|input|in|params?|body|cmd|args?)\b`)
	decoder     = regexp.MustCompile(`^(?:Decode|Unmarshal|Bind|ShouldBind|ReadJSON)`)
	database    = regexp.MustCompile(`(?i)(?:db|pool|conn)$`)
	whereStart  = regexp.MustCompile(`(?is)\sWHERE\s.*$`)
	emptied     = regexp.MustCompile(`(?is)^UPDATE\s.*?\sSET(?:\s+` + column + `\s*=\s*(?:NULL|'')\s*(?:,|$))+$`)
	setColumn   = regexp.MustCompile(`[\s,]([^\s,=]+)\s*=`)
	broughtBack = regexp.MustCompile(`(?i)(?:delet|remov|archiv)\w*"?\s*=`)
	nullTerm    = regexp.MustCompile(`(?i)([\w"]+)\s+IS\s+(?:NOT\s+)?NULL`)
	stateTerm   = regexp.MustCompile(`(?i)(status|state)\s*=\s*''`)
	// comments matches a comment, or a string literal to keep, since a
	// comment marker in one is text.
	comments = regexp.MustCompile(`(?s)` + quoted + `|--[^\n]*|/\*.*?\*/`)
)

// stripComments replaces each comment with a space.
func stripComments(sql string) string {
	return strings.TrimSpace(comments.ReplaceAllStringFunc(sql, func(m string) string {
		if m[0] == '\'' {
			return m
		}

		return " "
	}))
}

// keyedUpdate says whether sql is an UPDATE of the rows one set of key
// values picks.
func keyedUpdate(sql string) bool { return keyedWhereOf(sql) != "" }

// keyedWhereOf returns the WHERE clause of such an UPDATE, its texts emptied,
// or "" for any other statement.
func keyedWhereOf(sql string) string {
	s := stripComments(sql)

	table := updatedTable.FindStringSubmatch(s)
	m := keyedWhere.FindStringSubmatch(s)
	if table == nil || m == nil {
		return ""
	}

	// A literal's text is not a term: 'id = $1' is not a key.
	where := strs.ReplaceAllString(m[1], "''")
	name := strings.TrimSuffix(strings.Trim(table[1][strings.LastIndex(table[1], ".")+1:], `"`), "s")

	namedID := slices.ContainsFunc(keyedByNamedID.FindAllStringSubmatch(where, -1), func(m []string) bool {
		return strings.EqualFold(m[1], name)
	})
	if namedID || keyedByID.MatchString(where) || versioned(where) || spendsToken(where) {
		return where
	}

	return ""
}

func versioned(where string) bool {
	return keyedByVersion.MatchString(where) && len(params.FindAllString(where, 2)) == 2
}

// spendsToken says whether the clause lets one of two requests through: WHERE
// token = $1 AND used_at IS NULL, or WHERE id = $1 AND accepted = false.
func spendsToken(where string) bool {
	return keyedByToken.MatchString(where) && unused.MatchString(where) || spent.MatchString(where)
}
