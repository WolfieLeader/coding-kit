// Package mainrootctx reports context.Background() and context.TODO() calls
// outside func main() inside package main files.
//
// forbidigo allows context.Background() across the entire main.go file so that
// func main() can construct the root context. This analyzer closes that
// loophole for helper functions and methods in package main.
package mainrootctx

import (
	"go/ast"
	"slices"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/go/vet/internal/typeutil"
)

// Analyzer reports context.Background() and context.TODO() outside func main()
// in non-test files of package main.
var Analyzer = &analysis.Analyzer{
	Name:     "mainrootctx",
	Doc:      "report context.Background() and context.TODO() outside func main() in package main",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		if pass.Pkg.Name() != "main" {
			return
		}

		insp.WithStack([]ast.Node{(*ast.File)(nil), (*ast.CallExpr)(nil)}, func(n ast.Node, push bool, stack []ast.Node) bool {
			if !push {
				return false
			}

			if f, isFile := n.(*ast.File); isFile {
				return !typeutil.IsGenerated(f) && !typeutil.IsTestFile(pass, f)
			}

			call, isCall := n.(*ast.CallExpr)
			if isCall && typeutil.IsContextRoot(pass.TypesInfo, call) && !inMainFunc(stack) {
				pass.Reportf(call.Pos(), "context.Background()/TODO() in package main is only allowed in func main(); accept ctx context.Context instead")
			}

			return true
		})
	})
}

func inMainFunc(stack []ast.Node) bool {
	for _, n := range slices.Backward(stack) {
		switch node := n.(type) {
		case *ast.FuncLit:
			return false
		case *ast.FuncDecl:
			return node.Recv == nil && node.Name.Name == "main"
		}
	}

	return false
}
