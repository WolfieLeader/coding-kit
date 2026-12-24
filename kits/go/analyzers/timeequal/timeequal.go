// Package timeequal reports != comparisons on time.Time values.
//
// staticcheck QF1009 catches == on time.Time but does not flag !=.
// Direct != compares the monotonic clock reading and location pointer,
// not whether two instants represent the same point in time.
//
// A time compared with itself in another location (t != t.UTC()) is not
// reported: it checks the location, which Equal ignores. Neither are the times
// of two files (a.ModTime() != b.ModTime()).
package timeequal

import (
	"go/ast"
	"go/token"
	"go/types"
	"slices"
	"strings"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports != comparisons on time.Time values.
var Analyzer = &analysis.Analyzer{
	Name:     "timeequal",
	Doc:      "report != comparisons on time.Time values; use !a.Equal(b)",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		insp.WithStack([]ast.Node{(*ast.File)(nil), (*ast.BinaryExpr)(nil)}, func(n ast.Node, push bool, _ []ast.Node) bool {
			if !push {
				return false
			}

			if f, isFile := n.(*ast.File); isFile {
				return !typeutil.IsGenerated(f)
			}

			bin, isBin := n.(*ast.BinaryExpr)
			if !isBin || bin.Op != token.NEQ {
				return true
			}

			lt := pass.TypesInfo.TypeOf(bin.X)
			rt := pass.TypesInfo.TypeOf(bin.Y)
			if typeutil.IsNamedType(lt, "time", "Time") && typeutil.IsNamedType(rt, "time", "Time") &&
				!relocates(pass, bin.X, bin.Y) && !relocates(pass, bin.Y, bin.X) && (!isFileTime(pass, bin.X) || !isFileTime(pass, bin.Y)) {
				pass.Reportf(bin.OpPos, "do not compare time.Time with !=; use !a.Equal(b) to ignore monotonic clock and location")
			}

			return true
		})
	})
}

// relocates says whether moved is t.UTC(), t.Local() or t.In(loc), and t the
// same time in both places: a call such as time.Now() gives another one.
func relocates(pass *analysis.Pass, t, moved ast.Expr) bool {
	call, ok := ast.Unparen(moved).(*ast.CallExpr)
	if !ok || strings.Contains(types.ExprString(t), "(") {
		return false
	}

	sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr)
	fn := typeutil.CalleeFunc(pass.TypesInfo, call)

	return ok && slices.ContainsFunc([]string{"UTC", "Local", "In"}, func(name string) bool {
		return typeutil.IsMethod(fn, "time", "Time", name)
	}) && types.ExprString(ast.Unparen(sel.X)) == types.ExprString(ast.Unparen(t))
}

// isFileTime reports file.ModTime(), which holds no monotonic clock. The times of
// two files of one file system also share a location; an archive's may have another.
func isFileTime(pass *analysis.Pass, e ast.Expr) bool {
	call, ok := ast.Unparen(e).(*ast.CallExpr)

	return ok && typeutil.IsMethod(typeutil.CalleeFunc(pass.TypesInfo, call), "io/fs", "FileInfo", "ModTime")
}
