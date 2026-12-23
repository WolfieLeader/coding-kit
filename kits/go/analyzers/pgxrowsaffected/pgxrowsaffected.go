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
// match no row, and that is fine. So is an UPDATE by id alone after the function
// read the row with the same id: the row is there.
// DELETE is left out on purpose: a delete that
// matches no row usually is the result the caller wants (idempotent cleanup,
// logout, expiry), and an agent told to check it returns not-found there.
package pgxrowsaffected

import (
	"go/ast"
	"go/constant"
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
	t := info.TypeOf(call)
	tuple, ok := t.(*types.Tuple)
	if !ok || tuple.Len() < 2 {
		return ""
	}

	first := tuple.At(0).Type()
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

	return slices.ContainsFunc(constantStrings(info, call), func(sql string) bool {
		return keyedUpdate(sql) && !readBefore(info, call, sql, stack)
	})
}

// constantStrings returns the values of a call's constant string arguments.
func constantStrings(info *types.Info, call *ast.CallExpr) []string {
	var out []string

	for _, arg := range call.Args {
		if tv, ok := info.Types[arg]; ok && tv.Value != nil && tv.Value.Kind() == constant.String {
			out = append(out, constant.StringVal(tv.Value))
		}
	}

	return out
}

// readBefore says whether the function that holds update, an UPDATE by id
// alone, reads the row with the same id earlier.
func readBefore(info *types.Info, update *ast.CallExpr, sql string, stack []ast.Node) bool {
	table, id := rowByID(info, update, sql, updatedTable)

	i := slices.IndexFunc(stack, func(n ast.Node) bool {
		_, isFunc := n.(*ast.FuncDecl)

		return isFunc
	})
	if id == "" || i < 0 {
		return false
	}

	found := false

	ast.Inspect(stack[i], func(n ast.Node) bool {
		if call, ok := n.(*ast.CallExpr); ok && call.End() < update.Pos() {
			found = found || slices.ContainsFunc(constantStrings(info, call), func(read string) bool {
				from, readID := rowByID(info, call, read, readTable)

				return readID == id && strings.EqualFold(from, table)
			})
		}

		return !found
	})

	return found
}

// rowByID returns the table of a statement whose WHERE is only the row's id,
// and the argument that sets it, or nothing for any other statement.
func rowByID(info *types.Info, call *ast.CallExpr, sql string, tableOf *regexp.Regexp) (table, id string) {
	sql = stripComments(sql)
	from, where := tableOf.FindStringSubmatch(sql), idAlone.FindStringSubmatch(sql)
	at := slices.IndexFunc(call.Args, func(arg ast.Expr) bool {
		tv := info.Types[arg]

		return tv.Value != nil && tv.Value.Kind() == constant.String
	})

	if len(from) < 2 || len(where) < 2 || at < 0 {
		return "", ""
	}

	n, err := strconv.Atoi(where[1])
	if err != nil { // a "?", the last one
		n = strings.Count(strs.ReplaceAllString(sql, "''"), "?")
	}

	if at += n; at >= len(call.Args) {
		return "", ""
	}

	return from[1], types.ExprString(call.Args[at])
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

	updatedTable = regexp.MustCompile(`(?is)^UPDATE\s+(?:ONLY\s+)?([\w."]+)`)
	readTable    = regexp.MustCompile(`(?is)^SELECT\s.*?\sFROM\s+([\w."]+)`)
	idAlone      = regexp.MustCompile(`(?is)\sWHERE\s+(?:[\w"]+\.)*"?(?:id|uuid)"?\s*=\s*(?:\$(\d+)|(\?))(?:::\w+)?` +
		`(?:\s+FOR\s+(?:NO\s+KEY\s+)?UPDATE)?\s*;?\s*$`)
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
func keyedUpdate(sql string) bool {
	s := stripComments(sql)
	upper := strings.ToUpper(s)
	if !strings.HasPrefix(upper, "UPDATE ") && !strings.HasPrefix(upper, "UPDATE\t") && !strings.HasPrefix(upper, "UPDATE\n") {
		return false
	}

	m := keyedWhere.FindStringSubmatch(s)
	if len(m) != 2 {
		return false
	}

	// A literal's text is not a term: 'id = $1' is not a key.
	where := strs.ReplaceAllString(m[1], "''")

	if table := updatedTable.FindStringSubmatch(s); len(table) > 1 {
		for _, m := range keyedByNamedID.FindAllStringSubmatch(where, -1) {
			if name := table[1][strings.LastIndex(table[1], ".")+1:]; strings.EqualFold(m[1], strings.TrimSuffix(strings.Trim(name, `"`), "s")) {
				return true
			}
		}
	}

	return keyedByID.MatchString(where) ||
		keyedByVersion.MatchString(where) && len(params.FindAllString(where, 2)) == 2 ||
		keyedByToken.MatchString(where) && unused.MatchString(where)
}
