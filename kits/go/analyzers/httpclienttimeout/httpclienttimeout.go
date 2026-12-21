// Package httpclienttimeout reports net/http.Client values constructed without
// a Timeout (or with Timeout: 0).
//
// The zero-value http.Client has no timeout and can hang a goroutine
// indefinitely on a stalled peer. Clients that configure a custom Transport
// (e.g. streaming or SSE clients with Transport-level timeouts) are allowed
// unless Timeout is explicitly set to 0.
package httpclienttimeout

import (
	"go/ast"
	"go/types"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports net/http.Client values created without a Timeout.
var Analyzer = &analysis.Analyzer{
	Name:     "httpclienttimeout",
	Doc:      "report net/http.Client constructed without a Timeout (or with Timeout: 0)",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		configured := configuredClients(pass)
		nodes := []ast.Node{
			(*ast.File)(nil),
			(*ast.CompositeLit)(nil),
			(*ast.CallExpr)(nil),
			(*ast.ValueSpec)(nil),
		}

		insp.WithStack(nodes, func(n ast.Node, push bool, stack []ast.Node) bool {
			if !push {
				return false
			}

			switch node := n.(type) {
			case *ast.File:
				return !typeutil.IsGenerated(node) && !typeutil.IsTestFile(pass, node)
			case *ast.CompositeLit:
				checkCompositeLit(pass, node, stack, configured)
			case *ast.CallExpr:
				checkNewCall(pass, node, stack, configured)
			case *ast.ValueSpec:
				checkValueSpec(pass, node, configured)
			}

			return true
		})
	})
}

func configuredClients(pass *analysis.Pass) map[types.Object]bool {
	out := map[types.Object]bool{}

	for _, f := range pass.Files {
		ast.Inspect(f, func(n ast.Node) bool {
			if assign, ok := n.(*ast.AssignStmt); ok {
				recordClientConfig(pass.TypesInfo, assign, out)
			}

			return true
		})
	}

	return out
}

func recordClientConfig(info *types.Info, assign *ast.AssignStmt, out map[types.Object]bool) {
	for i, lhs := range assign.Lhs {
		sel, ok := ast.Unparen(lhs).(*ast.SelectorExpr)
		if !ok || (sel.Sel.Name != "Timeout" && sel.Sel.Name != "Transport") {
			continue
		}

		if sel.Sel.Name == "Timeout" && i < len(assign.Rhs) && typeutil.IsZeroInt(assign.Rhs[i]) {
			continue
		}

		id, ok := ast.Unparen(sel.X).(*ast.Ident)
		if !ok {
			continue
		}

		if obj := info.Uses[id]; obj != nil && typeutil.IsNamedOrPtr(obj.Type(), "net/http", "Client") {
			out[obj] = true
		}
	}
}

type clientFields struct {
	hasTimeout   bool
	hasTransport bool
	explicitZero bool
}

func inspectClientLit(info *types.Info, lit *ast.CompositeLit) clientFields {
	var fields clientFields

	for i, elt := range lit.Elts {
		if kv, ok := elt.(*ast.KeyValueExpr); ok {
			recordKeyValue(&fields, kv)

			continue
		}

		recordPositional(&fields, info, i, elt)
	}

	return fields
}

func recordKeyValue(fields *clientFields, kv *ast.KeyValueExpr) {
	key, ok := kv.Key.(*ast.Ident)
	if !ok {
		return
	}

	switch key.Name {
	case "Timeout":
		fields.hasTimeout = true
		fields.explicitZero = fields.explicitZero || typeutil.IsZeroInt(kv.Value)
	case "Transport":
		fields.hasTransport = true
	}
}

func recordPositional(fields *clientFields, info *types.Info, index int, elt ast.Expr) {
	// Positional http.Client{Transport, CheckRedirect, Jar, Timeout}
	if index == 0 && !isNilIdent(info, elt) {
		fields.hasTransport = true
	}

	if index == 3 {
		fields.hasTimeout = true
		fields.explicitZero = fields.explicitZero || typeutil.IsZeroInt(elt)
	}
}

func checkCompositeLit(pass *analysis.Pass, lit *ast.CompositeLit, stack []ast.Node, configured map[types.Object]bool) {
	if !typeutil.IsNamedType(pass.TypesInfo.TypeOf(lit), "net/http", "Client") {
		return
	}

	fields := inspectClientLit(pass.TypesInfo, lit)
	if fields.explicitZero {
		pass.Reportf(lit.Pos(), "http.Client sets Timeout: 0 (no timeout); set a positive Timeout")

		return
	}

	if fields.hasTimeout || fields.hasTransport {
		return
	}

	if assignedObj := assignedVar(pass.TypesInfo, stack); assignedObj != nil && configured[assignedObj] {
		return
	}

	pass.Reportf(lit.Pos(), "http.Client literal has no Timeout; set a positive Timeout")
}

func checkNewCall(pass *analysis.Pass, call *ast.CallExpr, stack []ast.Node, configured map[types.Object]bool) {
	id, ok := ast.Unparen(call.Fun).(*ast.Ident)
	if !ok || id.Name != "new" || len(call.Args) != 1 {
		return
	}

	if _, isBuiltin := pass.TypesInfo.Uses[id].(*types.Builtin); !isBuiltin {
		return
	}

	if !typeutil.IsNamedType(pass.TypesInfo.TypeOf(call.Args[0]), "net/http", "Client") {
		return
	}

	if assignedObj := assignedVar(pass.TypesInfo, stack); assignedObj != nil && configured[assignedObj] {
		return
	}

	pass.Reportf(call.Pos(), "new(http.Client) has no Timeout; set a positive Timeout")
}

func checkValueSpec(pass *analysis.Pass, spec *ast.ValueSpec, configured map[types.Object]bool) {
	if len(spec.Values) > 0 || spec.Type == nil {
		return
	}

	if !typeutil.IsNamedType(pass.TypesInfo.TypeOf(spec.Type), "net/http", "Client") {
		return
	}

	for _, name := range spec.Names {
		if name.Name == "_" {
			continue
		}

		obj := pass.TypesInfo.Defs[name]
		if obj != nil && configured[obj] {
			continue
		}

		pass.Reportf(name.Pos(), "zero-value http.Client %s has no Timeout; set a positive Timeout", name.Name)
	}
}

func assignedVar(info *types.Info, stack []ast.Node) types.Object {
	for i := len(stack) - 2; i >= 0; i-- {
		switch parent := stack[i].(type) {
		case *ast.UnaryExpr, *ast.ParenExpr:
			continue
		case *ast.AssignStmt:
			if len(parent.Lhs) == 1 {
				if id, ok := ast.Unparen(parent.Lhs[0]).(*ast.Ident); ok {
					if obj := info.Defs[id]; obj != nil {
						return obj
					}

					return info.Uses[id]
				}
			}

			return nil
		case *ast.ValueSpec:
			if len(parent.Names) == 1 {
				return info.Defs[parent.Names[0]]
			}

			return nil
		default:
			return nil
		}
	}

	return nil
}

func isNilIdent(info *types.Info, expr ast.Expr) bool {
	id, ok := ast.Unparen(expr).(*ast.Ident)
	if !ok {
		return false
	}

	_, ok = info.Uses[id].(*types.Nil)

	return ok
}
