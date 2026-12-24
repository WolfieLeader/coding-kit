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
// A constant is reported, also in a variable; a value read or picked at run time
// is not. Test files are skipped.
package websocketorigin

import (
	"go/ast"
	"go/types"
	"slices"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

const coderPath = "github.com/coder/websocket"

// Analyzer reports coder/websocket Accept options that turn off the Origin check.
var Analyzer = &analysis.Analyzer{
	Name: "websocketorigin",
	Doc:  "report coder/websocket AcceptOptions that accept every origin",
	Run:  run,
}

func run(pass *analysis.Pass) (any, error) {
	httpreq.Decls(pass, func(s *httpreq.Scope) {
		for n := range ast.Preorder(s.Decl) {
			switch n := n.(type) {
			case *ast.KeyValueExpr:
				if key, ok := n.Key.(*ast.Ident); ok {
					check(pass, s, key, n.Value)
				}
			case *ast.AssignStmt:
				for i, lhs := range n.Lhs {
					if sel, ok := lhs.(*ast.SelectorExpr); ok && len(n.Lhs) == len(n.Rhs) {
						check(pass, s, sel.Sel, n.Rhs[i])
					}
				}
			}
		}
	})

	return nil, nil
}

// check reports value when it is set on an AcceptOptions field and accepts every origin.
func check(pass *analysis.Pass, s *httpreq.Scope, name *ast.Ident, value ast.Expr) {
	field, ok := s.Info.Uses[name].(*types.Var)
	if !ok || field.Pkg() == nil || field.Pkg().Path() != coderPath {
		return
	}

	switch {
	case name.Name == "InsecureSkipVerify" && s.Always(value, func(e ast.Expr) bool { return typeutil.IsTrue(s.Info, e) }):
		pass.Reportf(value.Pos(), "InsecureSkipVerify turns off Accept's Origin check, so any web page can open this socket "+
			"with a visitor's cookies (cross-site WebSocket hijacking). List the origins that may connect in OriginPatterns; "+
			"a client with no Origin header, which is not a browser, is accepted already")
	case name.Name == "OriginPatterns" && s.Always(value, func(e ast.Expr) bool { return hasStar(s, e) }):
		pass.Reportf(value.Pos(), `OriginPatterns "*" accepts every origin, so any web page can open this socket `+
			"with a visitor's cookies (cross-site WebSocket hijacking). List the origins that may connect")
	}
}

func hasStar(s *httpreq.Scope, e ast.Expr) bool {
	list, ok := e.(*ast.CompositeLit)

	return ok && slices.ContainsFunc(list.Elts, func(e ast.Expr) bool { return s.Text(e) == "*" })
}
