// Package httpclienttimeout reports net/http.Client values constructed without
// a Timeout.
//
// The zero-value http.Client has no timeout and can hang a goroutine
// indefinitely on a stalled peer. Clients that configure a custom Transport
// (e.g. streaming or SSE clients with Transport-level timeouts) are allowed, but
// nil, http.DefaultTransport and an http.Transport that sets no limit are no
// custom ones. So is a local client when each request that it sends carries a
// context with a deadline, one that only gets copied, when the copies have a
// limit, and one that stands in for a client that the caller left out, when the
// requests carry the caller's context. Timeout: 0 written out passes too: on
// public code that is a stream that must stay open.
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
		c := newChecker(pass)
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

			if c.inline[n] {
				return true
			}

			switch node := n.(type) {
			case *ast.File:
				return !typeutil.IsGenerated(node) && !typeutil.IsTestFile(pass, node)
			case *ast.CompositeLit:
				c.checkCompositeLit(node, stack)
			case *ast.CallExpr:
				c.checkNewCall(node, stack)
			case *ast.ValueSpec:
				c.checkValueSpec(node)
			}

			return true
		})
	})
}

type checker struct {
	pass *analysis.Pass
	info *types.Info
	// open holds the variables whose *http.Transport nobody gives a limit.
	open map[types.Object]bool
	// configured holds the variables whose client another statement gives a limit.
	configured map[types.Object]bool
	// inline holds the clients in no variable whose requests carry a deadline.
	inline map[ast.Node]bool
}

func newChecker(pass *analysis.Pass) *checker {
	c := &checker{pass: pass, info: pass.TypesInfo, configured: map[types.Object]bool{}, inline: map[ast.Node]bool{}}
	c.open = c.openTransports()

	for _, f := range pass.Files {
		ast.Inspect(f, func(n ast.Node) bool {
			switch n := n.(type) {
			case *ast.AssignStmt:
				c.recordClientConfig(n)
			case *ast.FuncDecl:
				c.recordDeadline(n)
			}

			return true
		})
	}

	c.recordPrototypes()

	return c
}

func (c *checker) recordClientConfig(assign *ast.AssignStmt) {
	for i, lhs := range assign.Lhs {
		client, value := lhs, assign.Rhs[min(i, len(assign.Rhs)-1)]

		if field, ok := c.limitOf(lhs, value); ok {
			client = field.X
		} else if _, isWhole := ast.Unparen(lhs).(*ast.Ident); !isWhole || assign.Tok != token.ASSIGN || c.hasNoLimit(value) {
			continue
		}

		// A field is one for every value of its type, so it says nothing about the others.
		if v, ok := clientVar(c.info, client).(*types.Var); ok && !v.IsField() && typeutil.IsNamedOrPtr(v.Type(), "net/http", "Client") {
			c.configured[v] = true
		}
	}
}

// limitOf returns the client.Timeout that a value is put in, when that is a limit.
func (c *checker) limitOf(to, value ast.Expr) (*ast.SelectorExpr, bool) {
	sel, ok := ast.Unparen(to).(*ast.SelectorExpr)

	return sel, ok && c.isLimit(sel.Sel.Name, value)
}

// isLimit reports a Timeout, and a Transport other than the ones that wait for ever.
func (c *checker) isLimit(field string, value ast.Expr) bool {
	if field != "Transport" {
		return slices.Contains(limits, field)
	}

	value = ast.Unparen(value)
	if addr, ok := value.(*ast.UnaryExpr); ok && addr.Op == token.AND {
		value = ast.Unparen(addr.X)
	}

	if lit, ok := value.(*ast.CompositeLit); ok {
		return !c.isOpenTransport(lit)
	}

	obj := clientVar(c.info, value)

	return !c.info.Types[value].IsNil() && !c.open[obj] && (obj == nil || obj.Pkg() == nil || obj.Pkg().Path() != "net/http" || obj.Name() != "DefaultTransport")
}

// hasNoLimit reports a new client that has none: http.Client{}, &http.Client{} and new(http.Client).
func (c *checker) hasNoLimit(e ast.Expr) bool {
	e = ast.Unparen(e)
	if addr, ok := e.(*ast.UnaryExpr); ok {
		e = ast.Unparen(addr.X)
	}

	if call, ok := e.(*ast.CallExpr); ok && isNew(c.info, call) {
		return c.info.Types[call.Args[0]].IsType() || c.hasNoLimit(call.Args[0])
	}

	lit, ok := e.(*ast.CompositeLit)

	return ok && !c.setsLimit(lit)
}

// setsLimit reports a literal that writes a Timeout or a Transport. One without
// field names writes them all.
func (c *checker) setsLimit(lit *ast.CompositeLit) bool {
	return slices.ContainsFunc(lit.Elts, func(e ast.Expr) bool {
		field, ok := e.(*ast.KeyValueExpr)

		return !ok || c.isLimit(types.ExprString(field.Key), field.Value)
	})
}

func (c *checker) checkCompositeLit(lit *ast.CompositeLit, stack []ast.Node) {
	// In []*http.Client{{}} the inner literal has the pointer's type.
	if !typeutil.IsNamedOrPtr(c.info.TypeOf(lit), "net/http", "Client") {
		return
	}

	if c.setsLimit(lit) || c.isLimited(stack) || c.isFallback(stack) {
		return
	}

	c.pass.Reportf(lit.Pos(), "http.Client literal has no Timeout; set a positive Timeout")
}

func (c *checker) checkNewCall(call *ast.CallExpr, stack []ast.Node) {
	if !isNew(c.info, call) || !typeutil.IsNamedType(c.info.TypeOf(call.Args[0]), "net/http", "Client") {
		return
	}

	// new(http.Client{...}) is a literal, and checked as one. A copy of another
	// client has its limit, which http.DefaultClient lacks.
	if !c.info.Types[call.Args[0]].IsType() && !isDefaultClient(c.info, call.Args[0]) {
		return
	}

	if c.isLimited(stack) || c.isFallback(stack) {
		return
	}

	c.pass.Reportf(call.Pos(), "%s has no Timeout; set a positive Timeout", types.ExprString(call))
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

func (c *checker) checkValueSpec(spec *ast.ValueSpec) {
	if len(spec.Values) > 0 || !typeutil.IsNamedType(c.info.TypeOf(spec.Type), "net/http", "Client") {
		return
	}

	for _, name := range spec.Names {
		if name.Name == "_" {
			continue
		}

		obj := c.info.Defs[name]
		if obj != nil && c.configured[obj] {
			continue
		}

		c.pass.Reportf(name.Pos(), "zero-value http.Client %s has no Timeout; set a positive Timeout", name.Name)
	}
}

// isLimited reports whether the client at the end of stack is stored where other
// code gives it a limit: in a variable, or in an s.client that the same
// declaration sets later.
func (c *checker) isLimited(stack []ast.Node) bool {
	place := storedIn(c.info, stack)
	if place == nil {
		return false
	}

	if c.configured[clientVar(c.info, place)] {
		return true
	}

	for n := range ast.Preorder(stack[1]) {
		assign, ok := n.(*ast.AssignStmt)
		if !ok || assign.Pos() < stack[len(stack)-1].Pos() {
			continue
		}

		for i, e := range assign.Lhs {
			set, ok := c.limitOf(e, assign.Rhs[min(i, len(assign.Rhs)-1)])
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
