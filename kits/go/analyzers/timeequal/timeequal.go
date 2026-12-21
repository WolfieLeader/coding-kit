// Package timeequal reports != comparisons on time.Time values.
//
// staticcheck QF1009 catches == on time.Time but does not flag !=.
// Direct != compares the monotonic clock reading and location pointer,
// not whether two instants represent the same point in time.
package timeequal

import (
	"go/ast"
	"go/token"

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
			if typeutil.IsNamedType(lt, "time", "Time") && typeutil.IsNamedType(rt, "time", "Time") {
				pass.Reportf(bin.OpPos, "do not compare time.Time with !=; use !a.Equal(b) to ignore monotonic clock and location")
			}

			return true
		})
	})
}
