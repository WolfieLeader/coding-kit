// Package httpclienttimeout reports net/http.Client values constructed without
// a Timeout.
//
// The zero-value http.Client has no timeout and can hang a goroutine
// indefinitely on a stalled peer. Clients that configure a custom Transport
// (e.g. streaming or SSE clients with Transport-level timeouts) are allowed, but
// nil, http.DefaultTransport and &http.Transport{} are no custom ones.
// So is a local client whose requests carry a context with a deadline, and one
// with Timeout: 0 written out: on public code that is a stream that must stay
// open.
package httpclienttimeout

import (
	"go/ast"
	"go/token"
	"go/types"
	"slices"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// limits are the fields of a client that hold its limit.
var limits = []string{"Timeout", "Transport"}

// Analyzer reports net/http.Client values created without a Timeout.
var Analyzer = &analysis.Analyzer{
	Name:     "httpclienttimeout",
	Doc:      "report net/http.Client constructed without a Timeout",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		configured, inline := configuredClients(pass)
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

			if inline[n] {
				return true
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

// configuredClients returns the variables whose client another statement gives a
// limit, and the clients in no variable whose requests carry a deadline.
func configuredClients(pass *analysis.Pass) (configured map[types.Object]bool, inline map[ast.Node]bool) {
	configured, inline = map[types.Object]bool{}, map[ast.Node]bool{}

	for _, f := range pass.Files {
		ast.Inspect(f, func(n ast.Node) bool {
			switch n := n.(type) {
			case *ast.AssignStmt:
				recordClientConfig(pass.TypesInfo, n, configured)
			case *ast.FuncDecl:
				recordDeadline(pass.TypesInfo, n, configured, inline)
			}

			return true
		})
	}

	return configured, inline
}

func recordClientConfig(info *types.Info, assign *ast.AssignStmt, out map[types.Object]bool) {
	for i, lhs := range assign.Lhs {
		client, value := lhs, assign.Rhs[min(i, len(assign.Rhs)-1)]

		if field, ok := limitOf(info, lhs, value); ok {
			client = field.X
		} else if _, isWhole := ast.Unparen(lhs).(*ast.Ident); !isWhole || assign.Tok != token.ASSIGN || hasNoLimit(info, value) {
			continue
		}

		// A field is one for every value of its type, so it says nothing about the others.
		if v, ok := clientVar(info, client).(*types.Var); ok && !v.IsField() && typeutil.IsNamedOrPtr(v.Type(), "net/http", "Client") {
			out[v] = true
		}
	}
}

// limitOf returns the client.Timeout that a value is put in, when that is a limit.
func limitOf(info *types.Info, to, value ast.Expr) (*ast.SelectorExpr, bool) {
	sel, ok := ast.Unparen(to).(*ast.SelectorExpr)

	return sel, ok && isLimit(info, sel.Sel.Name, value)
}

// isLimit reports a Timeout, and a Transport other than the ones that wait for ever.
func isLimit(info *types.Info, field string, value ast.Expr) bool {
	if field != "Transport" {
		return slices.Contains(limits, field)
	}

	value = ast.Unparen(value)
	if addr, ok := value.(*ast.UnaryExpr); ok && addr.Op == token.AND {
		value = ast.Unparen(addr.X)
	}

	if lit, ok := value.(*ast.CompositeLit); ok {
		return len(lit.Elts) > 0 || !typeutil.IsNamedType(info.TypeOf(lit), "net/http", "Transport")
	}

	obj := clientVar(info, value)

	return !info.Types[value].IsNil() && (obj == nil || obj.Pkg() == nil || obj.Pkg().Path() != "net/http" || obj.Name() != "DefaultTransport")
}

// hasNoLimit reports a new client that has none: http.Client{}, &http.Client{} and new(http.Client).
func hasNoLimit(info *types.Info, e ast.Expr) bool {
	e = ast.Unparen(e)
	if addr, ok := e.(*ast.UnaryExpr); ok {
		e = ast.Unparen(addr.X)
	}

	if call, ok := e.(*ast.CallExpr); ok && isNew(info, call) {
		return info.Types[call.Args[0]].IsType() || hasNoLimit(info, call.Args[0])
	}

	lit, ok := e.(*ast.CompositeLit)

	return ok && !setsLimit(info, lit)
}

// recordDeadline records the local clients of fn whose requests get a context
// with a deadline: all of them when a request is made with that context, or the
// one that a call takes together with it.
func recordDeadline(info *types.Info, fn *ast.FuncDecl, out map[types.Object]bool, inline map[ast.Node]bool) {
	var (
		deadlines = map[types.Object]token.Pos{}
		clients   []types.Object
		senders   []ast.Node // the new clients whose method is called at once
		onRequest bool
	)

	ast.Inspect(fn, func(n ast.Node) bool {
		switch n := n.(type) {
		case *ast.Ident:
			if obj := info.Defs[n]; obj != nil && typeutil.IsNamedOrPtr(obj.Type(), "net/http", "Client") {
				clients = append(clients, obj)
			}
		case *ast.AssignStmt:
			call, isCall := n.Rhs[0].(*ast.CallExpr)
			if id, isIdent := n.Lhs[0].(*ast.Ident); isIdent && isCall && setsDeadline(typeutil.CalleeFunc(info, call)) {
				deadlines[info.ObjectOf(id)] = n.End()
			}
		case *ast.CallExpr:
			senders = append(senders, newClients(info, n.Fun)...)

			used := variables(info, n)
			if !slices.ContainsFunc(used, func(obj types.Object) bool {
				from, ok := deadlines[obj]

				return ok && n.Pos() > from
			}) {
				return true
			}

			onRequest = onRequest || setsContext(typeutil.CalleeFunc(info, n))

			for _, obj := range used {
				if slices.Contains(clients, obj) {
					out[obj] = true
				}
			}

			for _, client := range newClients(info, n) {
				inline[client] = true
			}
		}

		return true
	})

	if onRequest {
		for _, obj := range clients {
			out[obj] = true
		}

		for _, client := range senders {
			inline[client] = true
		}
	}
}

// newClients returns the clients that n makes, outside of a function in it.
func newClients(info *types.Info, n ast.Node) []ast.Node {
	var out []ast.Node

	ast.Inspect(n, func(n ast.Node) bool {
		switch n := n.(type) {
		case *ast.FuncLit:
			return false
		case *ast.CompositeLit:
			if typeutil.IsNamedOrPtr(info.TypeOf(n), "net/http", "Client") {
				out = append(out, n)
			}
		case *ast.CallExpr:
			if isNew(info, n) {
				out = append(out, n)
			}
		}

		return true
	})

	return out
}

// variables returns the variables that a call takes, its receiver included:
// client in dial(ctx, &Options{Client: &client}).
func variables(info *types.Info, call *ast.CallExpr) []types.Object {
	var out []types.Object

	ast.Inspect(call, func(n ast.Node) bool {
		if id, ok := n.(*ast.Ident); ok {
			out = append(out, info.Uses[id])
		}

		_, isFunc := n.(*ast.FuncLit)

		return !isFunc
	})

	return out
}

// setsContext matches the calls that give a request its context.
func setsContext(fn *types.Func) bool {
	return typeutil.IsFunc(fn, "net/http", "NewRequestWithContext") ||
		typeutil.IsMethod(fn, "net/http", "Request", "WithContext") ||
		typeutil.IsMethod(fn, "net/http", "Request", "Clone")
}

func setsDeadline(fn *types.Func) bool {
	return slices.ContainsFunc([]string{"WithTimeout", "WithDeadline", "WithTimeoutCause", "WithDeadlineCause"}, func(name string) bool {
		return typeutil.IsFunc(fn, "context", name)
	})
}

// setsLimit reports a literal that writes a Timeout or a Transport. One without
// field names writes them all.
func setsLimit(info *types.Info, lit *ast.CompositeLit) bool {
	return slices.ContainsFunc(lit.Elts, func(e ast.Expr) bool {
		field, ok := e.(*ast.KeyValueExpr)

		return !ok || isLimit(info, types.ExprString(field.Key), field.Value)
	})
}

func checkCompositeLit(pass *analysis.Pass, lit *ast.CompositeLit, stack []ast.Node, configured map[types.Object]bool) {
	// In []*http.Client{{}} the inner literal has the pointer's type.
	if !typeutil.IsNamedOrPtr(pass.TypesInfo.TypeOf(lit), "net/http", "Client") {
		return
	}

	if setsLimit(pass.TypesInfo, lit) || isLimited(pass.TypesInfo, stack, configured) {
		return
	}

	pass.Reportf(lit.Pos(), "http.Client literal has no Timeout; set a positive Timeout")
}

func checkNewCall(pass *analysis.Pass, call *ast.CallExpr, stack []ast.Node, configured map[types.Object]bool) {
	if !isNew(pass.TypesInfo, call) || !typeutil.IsNamedType(pass.TypesInfo.TypeOf(call.Args[0]), "net/http", "Client") {
		return
	}

	// new(http.Client{...}) is a literal, and checked as one. A copy of another
	// client has its limit, which http.DefaultClient lacks.
	if !pass.TypesInfo.Types[call.Args[0]].IsType() && !isDefaultClient(pass.TypesInfo, call.Args[0]) {
		return
	}

	if isLimited(pass.TypesInfo, stack, configured) {
		return
	}

	pass.Reportf(call.Pos(), "%s has no Timeout; set a positive Timeout", types.ExprString(call))
}

func isNew(info *types.Info, call *ast.CallExpr) bool {
	id, ok := ast.Unparen(call.Fun).(*ast.Ident)
	if !ok || id.Name != "new" || len(call.Args) != 1 {
		return false
	}

	_, isBuiltin := info.Uses[id].(*types.Builtin)

	return isBuiltin
}

// isDefaultClient says whether e is *http.DefaultClient.
func isDefaultClient(info *types.Info, e ast.Expr) bool {
	star, ok := ast.Unparen(e).(*ast.StarExpr)
	if !ok {
		return false
	}

	obj := clientVar(info, star.X)

	return obj != nil && obj.Pkg() != nil && obj.Pkg().Path() == "net/http" && obj.Name() == "DefaultClient"
}

func checkValueSpec(pass *analysis.Pass, spec *ast.ValueSpec, configured map[types.Object]bool) {
	if len(spec.Values) > 0 || !typeutil.IsNamedType(pass.TypesInfo.TypeOf(spec.Type), "net/http", "Client") {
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

// isLimited reports whether the client at the end of stack is stored where other
// code gives it a limit: in a variable, or in an s.client that the same
// declaration sets later.
func isLimited(info *types.Info, stack []ast.Node, configured map[types.Object]bool) bool {
	place := storedIn(info, stack)
	if place == nil {
		return false
	}

	if configured[clientVar(info, place)] {
		return true
	}

	for n := range ast.Preorder(stack[1]) {
		assign, ok := n.(*ast.AssignStmt)
		if !ok || assign.Pos() < stack[len(stack)-1].Pos() {
			continue
		}

		for i, e := range assign.Lhs {
			set, ok := limitOf(info, e, assign.Rhs[min(i, len(assign.Rhs)-1)])
			if ok && types.ExprString(set.X) == types.ExprString(place) {
				return true
			}
		}
	}

	return false
}

// storedIn returns what the value at the end of stack is stored in: client,
// s.client, and s.client too for s := service{client: value}. It returns nil for
// a value that goes elsewhere.
func storedIn(info *types.Info, stack []ast.Node) ast.Expr {
	at := len(stack) - 1
	for isAround(info, stack[at-1]) {
		at--
	}

	if field, ok := stack[at-1].(*ast.KeyValueExpr); ok {
		name, isName := field.Key.(*ast.Ident)
		if holder := storedIn(info, stack[:at-1]); holder != nil && isName {
			return &ast.SelectorExpr{X: holder, Sel: name}
		}

		return nil
	}

	value, _ := stack[at].(ast.Expr)

	return typeutil.Target(stack[at-1], value)
}

// isAround matches what stands around a new client: &http.Client{}, new(http.Client{}).
func isAround(info *types.Info, n ast.Node) bool {
	switch n := n.(type) {
	case *ast.UnaryExpr, *ast.ParenExpr:
		return true
	case *ast.CallExpr:
		return isNew(info, n)
	}

	return false
}

// clientVar returns the variable or field that expr names: client, s.client.
func clientVar(info *types.Info, expr ast.Expr) types.Object {
	if id := typeutil.UsedIdent(expr); id != nil {
		return info.ObjectOf(id)
	}

	return nil
}
