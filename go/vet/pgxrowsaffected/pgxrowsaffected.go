// Package pgxrowsaffected reports discarding the CommandTag or sql.Result
// returned by an UPDATE query.
//
// In PostgreSQL, an UPDATE matching zero rows succeeds with nil error.
// Discarding the result with `_, err := ...` hides missing-row bugs and
// stale-version race losses. Only an UPDATE of one row counts: SQL text whose
// WHERE clause is only column = parameter terms joined by AND (WHERE id = $1
// AND version = $2), or an Update* method, whose SQL is not in sight. A bulk
// or sweeper UPDATE (no WHERE, WHERE expires_at < now(), id = ANY($1)) may
// match no row, and that is fine. DELETE is left out on purpose: a delete that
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

	"github.com/WolfieLeader/coding-kit/go/vet/internal/typeutil"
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

// keyTerm is one "column = parameter" term: id = $1, "version" = ?, id = $2::uuid.
const keyTerm = `[\w."]+\s*=\s*(?:\$\d+|\?)(?:::\w+)?`

// keyedWhere matches a statement that ends in a WHERE clause of keyTerms
// joined by AND.
var keyedWhere = regexp.MustCompile(`(?is)\sWHERE\s+` + keyTerm + `(?:\s+AND\s+` + keyTerm + `)*\s*;?\s*$`)

// keyedUpdate says whether sql, after leading comments, is an UPDATE of the
// rows one set of key values picks.
func keyedUpdate(sql string) bool {
	s := strings.TrimSpace(sql)
	for {
		switch {
		case strings.HasPrefix(s, "--"):
			_, rest, found := strings.Cut(s, "\n")
			if !found {
				return false
			}

			s = strings.TrimSpace(rest)
		case strings.HasPrefix(s, "/*"):
			_, rest, found := strings.Cut(s, "*/")
			if !found {
				return false
			}

			s = strings.TrimSpace(rest)
		default:
			upper := strings.ToUpper(s)
			update := strings.HasPrefix(upper, "UPDATE ") || strings.HasPrefix(upper, "UPDATE\t") ||
				strings.HasPrefix(upper, "UPDATE\n")

			return update && keyedWhere.MatchString(s)
		}
	}
}
