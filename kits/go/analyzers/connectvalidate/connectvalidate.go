// Package connectvalidate reports connect.NewServer() called with no
// interceptors in a package that never calls protovalidate.
//
// Connect hands each request message to its handler as decoded: the
// buf.validate rules in the .proto files run only when protovalidate is
// called. In connect-go v2 a server's interceptors are the arguments to
// connect.NewServer (connectrpc.com/connect/v2 v2.2.0 connect.go:307), and
// connectrpc.com/validate v0.9.0 has the interceptor for it,
// validate.NewServerInterceptor() (validate.go:99). The connect-go README
// calls validation "almost always recommended" and imports
// connectrpc.com/validate/v2, a path that does not exist.
//
// A server with any interceptor is trusted, since a helper may validate, and
// so is every server in a package that imports connectrpc.com/validate or
// buf.build/go/protovalidate. Test files are skipped.
package connectvalidate

import (
	"go/ast"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

const connectPath = "connectrpc.com/connect/v2"

var validatePaths = []string{"connectrpc.com/validate", "buf.build/go/protovalidate"}

// Analyzer reports Connect servers that hand request messages to handlers unchecked.
var Analyzer = &analysis.Analyzer{
	Name:     "connectvalidate",
	Doc:      "report connect.NewServer with no interceptors in a package that never calls protovalidate",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

func run(pass *analysis.Pass) (any, error) {
	for _, f := range pass.Files {
		for _, p := range validatePaths {
			if typeutil.ImportsPath(f, p) && !typeutil.IsTestFile(pass, f) {
				return nil, nil
			}
		}
	}

	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		insp.Nodes([]ast.Node{(*ast.File)(nil), (*ast.CallExpr)(nil)}, func(n ast.Node, push bool) bool {
			switch n := n.(type) {
			case *ast.File:
				return push && !typeutil.IsGenerated(n) && !typeutil.IsTestFile(pass, n)
			case *ast.CallExpr:
				if push && len(n.Args) == 0 && typeutil.IsFunc(typeutil.CalleeFunc(pass.TypesInfo, n), connectPath, "NewServer") {
					pass.Reportf(n.Pos(), "connect.NewServer has no interceptors, so each handler gets its request message unchecked: "+
						"the buf.validate rules in the .proto files run only when protovalidate is called. "+
						"Pass validate.NewServerInterceptor() from connectrpc.com/validate")
				}
			}

			return push
		})
	})
}
