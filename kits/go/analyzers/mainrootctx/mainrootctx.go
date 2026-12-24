// Package mainrootctx reports context.Background() and context.TODO() calls
// outside func main() in a package main file named main.go.
//
// forbidigo allows context.Background() across the entire main.go file so that
// func main() can construct the root context. This analyzer closes that
// loophole for helper functions and methods there; forbidigo already reports
// the package's other files.
//
// The root may also be made where the program learns that it must stop, in a
// function that gets no context: signal.NotifyContext(context.Background(),
// os.Interrupt, syscall.SIGTERM). A run() that main calls does so, since its
// deferred calls run before os.Exit.
package mainrootctx

import (
	"go/ast"
	"go/types"
	"path/filepath"
	"slices"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports context.Background() and context.TODO() outside func main()
// in the main.go file of package main.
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
				return filepath.Base(pass.Fset.Position(f.Pos()).Filename) == "main.go" && !typeutil.IsGenerated(f)
			}

			call, isCall := n.(*ast.CallExpr)
			if isCall && typeutil.IsContextRoot(pass.TypesInfo, call) && !inMainFunc(stack) && !isStopSignal(pass.TypesInfo, stack) {
				pass.Reportf(call.Pos(), "context.Background()/TODO() in package main is only allowed in func main(); "+
					"pass ctx in, and for shutdown work that must outlive it use context.WithTimeout(context.WithoutCancel(ctx), d)")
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

// isStopSignal says whether the root context at the end of stack goes straight
// into a signal.NotifyContext that ends it when the program is told to stop, in
// a function that is given no context to pass on.
func isStopSignal(info *types.Info, stack []ast.Node) bool {
	root := stack[len(stack)-1]
	notify, ok := stack[len(stack)-2].(*ast.CallExpr)

	if !ok || !typeutil.IsFunc(typeutil.CalleeFunc(info, notify), "os/signal", "NotifyContext") || notify.Args[0] != root {
		return false
	}

	signals := notify.Args[1:]
	if notify.Ellipsis.IsValid() {
		list, isHere := signals[0].(*ast.CompositeLit)
		if !isHere { // nothing here says that it stops for less
			list = &ast.CompositeLit{}
		}

		signals = list.Elts
	}

	if len(signals) > 0 && !slices.ContainsFunc(signals, func(e ast.Expr) bool { return stops(info, e) }) {
		return false
	}

	for _, n := range slices.Backward(stack) {
		switch node := n.(type) {
		case *ast.FuncLit:
			return false
		case *ast.FuncDecl:
			return !slices.ContainsFunc(node.Type.Params.List, func(p *ast.Field) bool {
				return typeutil.IsNamedType(info.TypeOf(p.Type), "context", "Context")
			})
		}
	}

	return false
}

// stops matches os.Interrupt, syscall.SIGINT and syscall.SIGTERM.
func stops(info *types.Info, e ast.Expr) bool {
	id := typeutil.UsedIdent(e)
	if id == nil {
		return false
	}

	obj := info.Uses[id]

	return obj != nil && obj.Pkg() != nil && slices.Contains([]string{"os", "syscall", "golang.org/x/sys/unix"}, obj.Pkg().Path()) &&
		slices.Contains([]string{"Interrupt", "SIGINT", "SIGTERM"}, obj.Name())
}
