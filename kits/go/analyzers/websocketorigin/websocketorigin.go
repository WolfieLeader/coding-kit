// Package websocketorigin reports github.com/coder/websocket (the kit's
// WebSocket pick) Accept options that accept a handshake from every origin.
//
// Accept rejects a cross-origin browser handshake by default, and accepts one
// with no Origin header, which comes from a client that is not a browser
// (coder/websocket v1.8.17 accept.go:117, 229-233). CORS does not apply to a
// WebSocket, so a server that accepts every origin lets any web page open the
// socket with a visitor's cookies (cross-site WebSocket hijacking). Two
// settings do that: InsecureSkipVerify set to true, and the pattern "*" in
// OriginPatterns, which the package's own docs warn against (accept.go:31-54).
// A constant is reported; a value read at run time is not. Test files are
// skipped.
package websocketorigin

import (
	"go/ast"
	"go/constant"
	"go/types"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

const coderPath = "github.com/coder/websocket"

// Analyzer reports coder/websocket Accept options that turn off the Origin check.
var Analyzer = &analysis.Analyzer{
	Name:     "websocketorigin",
	Doc:      "report coder/websocket AcceptOptions that accept every origin",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		nodes := []ast.Node{(*ast.File)(nil), (*ast.KeyValueExpr)(nil), (*ast.AssignStmt)(nil)}
		insp.Nodes(nodes, func(n ast.Node, push bool) bool {
			switch n := n.(type) {
			case *ast.File:
				return push && !typeutil.IsGenerated(n) && !typeutil.IsTestFile(pass, n)
			case *ast.KeyValueExpr:
				if key, ok := n.Key.(*ast.Ident); ok && push {
					check(pass, pass.TypesInfo.Uses[key], n.Value)
				}
			case *ast.AssignStmt:
				if push && len(n.Lhs) == len(n.Rhs) {
					for i, lhs := range n.Lhs {
						if sel, ok := lhs.(*ast.SelectorExpr); ok {
							check(pass, pass.TypesInfo.Uses[sel.Sel], n.Rhs[i])
						}
					}
				}
			}

			return push
		})
	})
}

// check reports value when it is set on an AcceptOptions field that accepts every origin.
func check(pass *analysis.Pass, field types.Object, value ast.Expr) {
	v, ok := field.(*types.Var)
	if !ok || !v.IsField() || v.Pkg() == nil || v.Pkg().Path() != coderPath {
		return
	}

	switch v.Name() {
	case "InsecureSkipVerify":
		if c := pass.TypesInfo.Types[value].Value; c != nil && c.Kind() == constant.Bool && constant.BoolVal(c) {
			pass.Reportf(value.Pos(), "InsecureSkipVerify turns off Accept's Origin check, so any web page can open this socket "+
				"with a visitor's cookies (cross-site WebSocket hijacking). List the origins that may connect in OriginPatterns; "+
				"a client with no Origin header, which is not a browser, is accepted already")
		}
	case "OriginPatterns":
		lit, ok := ast.Unparen(value).(*ast.CompositeLit)
		if !ok {
			return
		}

		for _, elt := range lit.Elts {
			if c := pass.TypesInfo.Types[elt].Value; c != nil && c.Kind() == constant.String && constant.StringVal(c) == "*" {
				pass.Reportf(elt.Pos(), `OriginPatterns "*" accepts every origin, so any web page can open this socket `+
					"with a visitor's cookies (cross-site WebSocket hijacking). List the origins that may connect")
			}
		}
	}
}
