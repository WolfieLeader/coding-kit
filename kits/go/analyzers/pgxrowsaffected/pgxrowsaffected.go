// Package pgxrowsaffected reports discarding the CommandTag or sql.Result
// returned by an UPDATE query.
//
// In PostgreSQL, an UPDATE matching zero rows succeeds with nil error.
// Discarding the result with `_, err := ...` hides missing-row bugs and
// stale-version race losses. Only an UPDATE of one row counts: SQL text whose
// WHERE clause is only terms joined by AND, each column = parameter, column =
// literal or column IS [NOT] NULL, with at least one parameter term (WHERE id
// = $1 AND status = 'pending', WHERE id = @id), or an Update* method, whose
// SQL is not in sight. A bulk or sweeper UPDATE (no WHERE, WHERE expires_at <
// now(), id = ANY($1), WHERE status = 'pending') may match no row, and that is
// fine. DELETE is left out on purpose: a delete that
// matches no row usually is the result the caller wants (idempotent cleanup,
// logout, expiry), and an agent told to check it returns not-found there.
package pgxrowsaffected

import (
	"go/ast"
	"go/constant"
	"go/types"
	"regexp"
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
		insp.WithStack([]ast.Node{(*ast.File)(nil), (*ast.AssignStmt)(nil)}, func(n ast.Node, push bool, _ []ast.Node) bool {
			if !push {
				return false
			}

			if f, isFile := n.(*ast.File); isFile {
				return !typeutil.IsGenerated(f) && !typeutil.IsTestFile(pass, f)
			}

			if assign, isAssign := n.(*ast.AssignStmt); isAssign {
				checkAssign(pass, assign)
			}

			return true
		})
	})
}

func checkAssign(pass *analysis.Pass, assign *ast.AssignStmt) {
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
	if resultKind != "" && isUpdateCall(pass.TypesInfo, call) {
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

func isUpdateCall(info *types.Info, call *ast.CallExpr) bool {
	if fn := typeutil.CalleeFunc(info, call); fn != nil && strings.HasPrefix(fn.Name(), "Update") {
		return true
	}

	for _, arg := range call.Args {
		tv, ok := info.Types[arg]
		if !ok || tv.Value == nil || tv.Value.Kind() != constant.String {
			continue
		}

		if keyedUpdate(constant.StringVal(tv.Value)) {
			return true
		}
	}

	return false
}

// A WHERE clause picks one row when it is only terms joined by AND, each a
// column equal to a parameter or a literal, or IS [NOT] NULL, and at least
// one term pins a column to a parameter: WHERE id = $1 AND status = 'pending'.
const (
	quoted   = `'(?:[^']|'')*'`
	param    = `(?:\$\d+|\?|@\w+)(?:::\w+)?`
	literal  = `(?:` + quoted + `|-?\d+(?:\.\d+)?|true|false)(?:::\w+)?`
	column   = `[\w."]+`
	term     = column + `\s*(?:=\s*(?:` + param + `|` + literal + `)|IS\s+(?:NOT\s+)?NULL)`
	keyParam = column + `\s*=\s*` + param
)

var (
	// keyedWhere matches a statement that ends in such a WHERE clause.
	keyedWhere = regexp.MustCompile(`(?is)\sWHERE\s+(` + term + `(?:\s+AND\s+` + term + `)*)\s*;?\s*$`)
	keyed      = regexp.MustCompile(`(?i)` + keyParam)
	strs       = regexp.MustCompile(quoted)
	// comments matches a comment, or a string literal to keep, since a
	// comment marker in one is text.
	comments = regexp.MustCompile(`(?s)` + quoted + `|--[^\n]*|/\*.*?\*/`)
)

// keyedUpdate says whether sql is an UPDATE of the rows one set of key
// values picks.
func keyedUpdate(sql string) bool {
	s := strings.TrimSpace(comments.ReplaceAllStringFunc(sql, func(m string) string {
		if m[0] == '\'' {
			return m
		}

		return " "
	}))
	upper := strings.ToUpper(s)
	if !strings.HasPrefix(upper, "UPDATE ") && !strings.HasPrefix(upper, "UPDATE\t") && !strings.HasPrefix(upper, "UPDATE\n") {
		return false
	}

	m := keyedWhere.FindStringSubmatch(s)

	// A literal's text is not a term: 'id = $1' is not a key.
	return len(m) == 2 && keyed.MatchString(strs.ReplaceAllString(m[1], "''"))
}
