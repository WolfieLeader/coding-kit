// Package httperrortext reports http.Error calls that send an error's text
// with a constant 5xx status. A server error comes from below the handler: a
// database, a file, an upstream call. Its text can name hosts, users, file
// paths, SQL or secrets, and the client did nothing to cause it. Log the error
// and send http.StatusText(code).
//
// The message counts as an error's text when it holds x.Error() on an error,
// or an error passed to fmt.Sprint, Sprintf or Sprintln. A 4xx status is not
// reported: it names the caller's own mistake, such as a body that failed to
// decode. Nor is a status known only at run time.
package httperrortext

import (
	"go/ast"
	"go/constant"
	"go/types"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports http.Error calls that send an error's text with a 5xx status.
var Analyzer = &analysis.Analyzer{
	Name:     "httperrortext",
	Doc:      "report http.Error calls that send an error's text with a 5xx status; log the error and send http.StatusText(code)",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

const message = "http.Error sends the error's text to the client with a 5xx status, " +
	"and it can name hosts, users, paths, SQL or secrets: log the error and send http.StatusText(code)"

var errorType = types.Universe.Lookup("error").Type().Underlying().(*types.Interface) //nolint:forcetypeassert // the universe's error is an interface.

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		nodes := []ast.Node{(*ast.File)(nil), (*ast.CallExpr)(nil)}

		insp.WithStack(nodes, func(n ast.Node, push bool, _ []ast.Node) bool {
			if !push {
				return false
			}

			switch n := n.(type) {
			case *ast.File:
				return typeutil.ImportsPath(n, "net/http") && !typeutil.IsGenerated(n) && !typeutil.IsTestFile(pass, n)
			case *ast.CallExpr:
				if len(n.Args) == 3 && typeutil.IsFunc(typeutil.CalleeFunc(pass.TypesInfo, n), "net/http", "Error") &&
					isServerStatus(pass.TypesInfo, n.Args[2]) && holdsErrorText(pass.TypesInfo, n.Args[1]) {
					pass.Reportf(n.Pos(), message)
				}
			}

			return true
		})
	})
}

func isServerStatus(info *types.Info, expr ast.Expr) bool {
	tv, ok := info.Types[expr]
	if !ok || tv.Value == nil {
		return false
	}
	code, exact := constant.Int64Val(constant.ToInt(tv.Value))

	return exact && code >= 500 && code <= 599
}

func isError(info *types.Info, expr ast.Expr) bool {
	t := info.TypeOf(expr)

	return t != nil && types.Implements(t, errorType)
}

func holdsErrorText(info *types.Info, msg ast.Expr) bool {
	found := false
	ast.Inspect(msg, func(n ast.Node) bool {
		call, ok := n.(*ast.CallExpr)
		if found || !ok {
			return !found
		}
		if sel, isSel := call.Fun.(*ast.SelectorExpr); isSel && sel.Sel.Name == "Error" && len(call.Args) == 0 &&
			isError(info, sel.X) {
			found = true

			return false
		}
		fn := typeutil.CalleeFunc(info, call)
		if typeutil.IsFunc(fn, "fmt", "Sprint") || typeutil.IsFunc(fn, "fmt", "Sprintf") || typeutil.IsFunc(fn, "fmt", "Sprintln") {
			for _, arg := range call.Args {
				if isError(info, arg) {
					found = true

					return false
				}
			}
		}

		return true
	})

	return found
}
