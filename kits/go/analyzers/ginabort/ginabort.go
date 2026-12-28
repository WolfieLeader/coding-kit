// Package ginabort reports a Gin middleware that refuses a request and lets the
// next handler run all the same.
//
// c.JSON(401, …) writes an answer, and return ends only the middleware: Gin's
// loop over the handlers goes on until one calls Abort (gin v1.12.0
// context.go:188-209). The caller reads 401, and the handler behind it has
// deleted the user.
//
// A middleware is what Use and Group get, and each handler of a route before its
// last. It may be a function, a closure, a method, or what a function returns,
// also of another package. These pass: an answer after c.Next(), one beside an
// Abort in the same run, and a call that can hold the Abort where nobody sees it:
// a function in a variable, or a method of an interface.
package ginabort

import (
	"go/ast"
	"go/constant"
	"go/types"
	"net/http"
	"slices"
	"strings"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

const ginPath = "github.com/gin-gonic/gin"

// Analyzer reports a Gin middleware that answers with an error and doesn't stop the request.
var Analyzer = &analysis.Analyzer{
	Name:      "ginabort",
	Doc:       "report a Gin middleware that answers 400 or more and doesn't call Abort",
	FactTypes: []analysis.Fact{(*behavior)(nil)},
	Run:       run,
}

// middlewares says which handlers of a call are none that ends a route: from the first argument
// that is a handler, and up to the last one or without it.
var middlewares = map[string]struct {
	from      int
	isLastOne bool
}{
	"Use": {0, false}, "Group": {1, false}, "NoRoute": {0, true}, "NoMethod": {0, true},
	"Handle": {2, true}, "Match": {2, true}, "Any": {1, true},
	"GET": {1, true}, "HEAD": {1, true}, "POST": {1, true}, "PUT": {1, true}, "PATCH": {1, true}, "DELETE": {1, true}, "OPTIONS": {1, true},
}

// answers are the methods of gin.Context whose first argument is the status.
var answers = []string{
	"AsciiJSON", "BSON", "Data", "DataFromReader", "HTML", "IndentedJSON", "JSON", "JSONP", "Negotiate", "ProtoBuf",
	"PureJSON", "Render", "SecureJSON", "Status", "String", "TOML", "XML", "YAML",
}

// behavior says what a function does with the gin.Context that it gets.
type behavior struct {
	// Stops says that it may call Abort.
	Stops bool
	// Status is the one that it always answers with, or 0. With StatusAt it is that argument, counted from 1.
	Status, StatusAt int
	// Refuses is the status that it answers with as a middleware, or in the one that it returns, without an Abort.
	Refuses int
}

func (*behavior) AFact() {}

type checker struct {
	pass    *analysis.Pass
	scopes  map[*types.Func]*httpreq.Scope
	vars    map[*types.Var]*httpreq.Scope
	parents map[*httpreq.Scope]map[ast.Node]ast.Node
	known   map[*types.Func]behavior
	done    map[ast.Node]bool
}

func run(pass *analysis.Pass) (any, error) {
	c := &checker{
		pass: pass, scopes: map[*types.Func]*httpreq.Scope{}, vars: map[*types.Var]*httpreq.Scope{},
		parents: map[*httpreq.Scope]map[ast.Node]ast.Node{}, known: map[*types.Func]behavior{}, done: map[ast.Node]bool{},
	}

	var (
		all       []*httpreq.Scope
		functions []*types.Func
	)

	httpreq.Decls(pass, func(s *httpreq.Scope) {
		all = append(all, s)

		if fn := c.indexDecl(s); fn != nil {
			functions = append(functions, fn)
		}
	})

	for _, fn := range functions {
		if b := c.behaviorOf(fn); fn.Exported() && b != (behavior{}) {
			pass.ExportObjectFact(fn, &b)
		}
	}

	for _, s := range all {
		for call, fn := range s.Calls {
			for _, handler := range middlewaresOf(call, fn) {
				c.check(s, handler)
			}
		}
	}

	return nil, nil
}

func (c *checker) indexDecl(s *httpreq.Scope) *types.Func {
	switch decl := s.Decl.(type) {
	case *ast.FuncDecl:
		if decl.Body != nil {
			if fn, ok := s.Info.Defs[decl.Name].(*types.Func); ok {
				c.scopes[fn] = s

				return fn
			}
		}
	case *ast.GenDecl:
		for _, spec := range decl.Specs {
			if values, ok := spec.(*ast.ValueSpec); ok {
				for _, name := range values.Names {
					if v, ok := s.Info.Defs[name].(*types.Var); ok {
						c.vars[v] = s
					}
				}
			}
		}
	}

	return nil
}

// middlewaresOf returns the handlers that call puts before another one.
func middlewaresOf(call *ast.CallExpr, fn *types.Func) []ast.Expr {
	takes, ok := middlewares[fn.Name()]
	if !ok || fn.Pkg() == nil || fn.Pkg().Path() != ginPath || fn.Signature().Recv() == nil || call.Ellipsis.IsValid() {
		return nil
	}

	end := len(call.Args)
	if takes.isLastOne {
		end--
	}

	return call.Args[min(takes.from, max(end, 0)):max(end, 0)]
}

// handler is a function that Gin runs: its code here, or a function of another package.
type handler struct {
	in   *httpreq.Scope
	code ast.Node // the declaration or the closure
	far  *types.Func
}

func (c *checker) check(s *httpreq.Scope, given ast.Expr) {
	for _, h := range c.resolve(s, given, map[any]bool{}) {
		if h.far != nil {
			if status := c.behaviorOf(h.far).Refuses; status > 0 {
				c.pass.Reportf(given.Pos(), "%s.%s answers %d, and the next handler still runs: let it call c.Abort() too, or c.AbortWithStatusJSON",
					h.far.Pkg().Name(), h.far.Name(), status)
			}

			continue
		}

		for call, status := range c.refusals(h) {
			if !c.done[call] {
				c.done[call] = true
				c.pass.Reportf(call.Pos(), "this answers %d, and the next handler still runs: the return ends only this one. "+
					"Call c.Abort() too, or c.AbortWithStatusJSON", status)
			}
		}
	}
}

// resolve returns the functions that e can stand for: auth, s.auth, auth("key"), a closure, or a variable with one.
func (c *checker) resolve(s *httpreq.Scope, e ast.Expr, seen map[any]bool) []handler {
	e = ast.Unparen(e)

	switch x := e.(type) {
	case *ast.FuncLit:
		return []handler{{in: s, code: x}}
	case *ast.CallExpr:
		if s.Info.Types[x.Fun].IsType() {
			return c.resolve(s, x.Args[0], seen)
		}
	}

	if v := s.Var(e); v != nil {
		if seen[v] {
			return nil
		}

		seen[v] = true

		var all []handler
		for _, held := range s.Held(e) {
			in := s
			if pkgScope := c.vars[v]; pkgScope != nil && pkgScope.Decl.Pos() <= held.Pos() && held.Pos() < pkgScope.Decl.End() {
				in = pkgScope
			}

			all = append(all, c.resolve(in, held, seen)...)
		}

		return all
	}

	call, isCall := e.(*ast.CallExpr)
	if isCall {
		e = call.Fun
	}

	name := typeutil.UsedIdent(e)
	if name == nil {
		return nil
	}

	fn, ok := s.Info.Uses[name].(*types.Func)
	if !ok || seen[fn] {
		return nil
	}

	seen[fn] = true
	fn = fn.Origin()

	in := c.scopes[fn]
	if in == nil {
		return []handler{{far: fn}}
	}

	if !isCall {
		return []handler{{in: in, code: in.Decl}}
	}

	return c.returned(in, seen)
}

// returned returns the handlers that a function makes: return func(c *gin.Context) { … }.
func (c *checker) returned(in *httpreq.Scope, seen map[any]bool) []handler {
	var all []handler

	for n := range ast.Preorder(in.Decl) {
		if ret, ok := n.(*ast.ReturnStmt); ok && len(ret.Results) > 0 && in.Func(ret) == ast.Node(in.Decl) {
			all = append(all, c.resolve(in, ret.Results[0], seen)...)
		}
	}

	return all
}

// behaviorOf reads a function once. One that this package doesn't show, and that has no fact, does nothing.
func (c *checker) behaviorOf(fn *types.Func) behavior {
	fn = fn.Origin()
	if b, ok := c.known[fn]; ok {
		return b
	}

	var b behavior

	c.known[fn] = b // while it is being read

	s := c.scopes[fn]
	if s == nil {
		if fn.Pkg() == c.pass.Pkg {
			b.Stops = true // generated, or a method of an interface
		} else {
			c.pass.ImportObjectFact(fn, &b)
		}

		c.known[fn] = b

		return b
	}

	sig := fn.Signature()

	if slices.ContainsFunc(slices.Collect(sig.Params().Variables()), func(v *types.Var) bool { return isContext(v.Type()) }) {
		b.Stops = c.holdsAbort(s, s.Decl)
		b.Status, b.StatusAt = c.always(s, sig)
	}

	c.known[fn] = b

	handlers := []handler{{in: s, code: s.Decl}}
	if !isHandler(sig) {
		handlers = nil
		if sig.Results().Len() > 0 {
			if made, ok := typeutil.Under[*types.Signature](sig.Results().At(0).Type()); ok && isHandler(made) {
				handlers = c.returned(s, map[any]bool{fn: true})
			}
		}
	}

	for _, h := range handlers {
		if h.far != nil {
			b.Refuses = max(b.Refuses, c.behaviorOf(h.far).Refuses)

			continue
		}

		for _, status := range c.refusals(h) {
			b.Refuses = max(b.Refuses, status)
		}
	}

	c.known[fn] = b

	return b
}

// always returns the status that a function answers with on every way through it.
func (c *checker) always(s *httpreq.Scope, sig *types.Signature) (status, at int) {
	decl, _ := s.Decl.(*ast.FuncDecl)

	for _, stmt := range decl.Body.List {
		line, ok := stmt.(*ast.ExprStmt)
		if !ok {
			continue
		}

		call, _ := ast.Unparen(line.X).(*ast.CallExpr)

		given := c.statusOf(s, call)
		if given == nil {
			continue
		}

		if v := s.Var(given); v != nil {
			at = slices.Index(slices.Collect(sig.Params().Variables()), v) + 1
		}

		return refusal(s, given), at
	}

	return 0, 0
}

// statusOf returns the status that call answers with, or nil.
func (c *checker) statusOf(s *httpreq.Scope, call *ast.CallExpr) ast.Expr {
	fn := typeutil.CalleeFunc(s.Info, call)
	if fn == nil || len(call.Args) != fn.Signature().Params().Len() && !fn.Signature().Variadic() {
		return nil
	}

	switch {
	case isContextMethod(fn) && slices.Contains(answers, fn.Name()):
		return call.Args[0]
	case typeutil.IsFunc(fn, "net/http", "Error") && isWriter(s.Info, call.Args[0]):
		return call.Args[2]
	case fn.Name() == "WriteHeader":
		if on, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr); ok && isWriter(s.Info, on.X) {
			return call.Args[0]
		}
	case getsContext(s.Info, call):
		if at := c.behaviorOf(fn).StatusAt; at > 0 && at <= len(call.Args) {
			return call.Args[at-1]
		}
	}

	return nil
}

// refusal returns a status of 400 or more that is written in the code, or 0.
func refusal(s *httpreq.Scope, status ast.Expr) int {
	value := s.Info.Types[status].Value
	if value == nil || value.Kind() != constant.Int {
		return 0
	}

	if code, _ := constant.Int64Val(value); code >= http.StatusBadRequest {
		return int(code)
	}

	return 0
}

// refusals yields each answer of a middleware after which the next handler still runs, with its status.
func (c *checker) refusals(h handler) func(yield func(*ast.CallExpr, int) bool) {
	return func(yield func(*ast.CallExpr, int) bool) {
		var calls []*ast.CallExpr

		for call := range h.in.Calls {
			if h.in.Func(call) == h.code {
				calls = append(calls, call)
			}
		}

		// A closure in it may run at any time, such as stop := func() { c.Abort() }.
		// A deferred closure (e.g. panic recovery) does not stop normal early returns.
		for n := range ast.Preorder(h.code) {
			if inner, ok := n.(*ast.FuncLit); ok && n != h.code && !c.isDeferred(h.in, inner, h.code) && c.holdsAbort(h.in, inner) {
				return
			}
		}

		for _, call := range calls {
			status := 0
			if given := c.statusOf(h.in, call); given != nil {
				status = refusal(h.in, given)
			} else if fn := typeutil.CalleeFunc(h.in.Info, call); getsContext(h.in.Info, call) && !isContextMethod(fn) {
				status = c.behaviorOf(fn).Status
			}

			if status == 0 || c.isStopped(h, call) || slices.ContainsFunc(calls, func(next *ast.CallExpr) bool {
				return next.Pos() < call.Pos() && isNext(h.in.Info, next) && h.in.Together(next, call)
			}) {
				continue
			}

			if !yield(call, status) {
				return
			}
		}
	}
}

// isStopped reports whether each run with this answer also comes by a call that may be the Abort.
func (c *checker) isStopped(h handler, answer *ast.CallExpr) bool {
	for n := range ast.Preorder(h.code) {
		call, ok := n.(*ast.CallExpr)
		if ok && c.mayAbort(h.in, call) && c.isAround(h.in, c.list(h.in, call), answer) && (call == answer || h.in.Together(call, answer)) {
			return true
		}
	}

	return false
}

// list returns the block or the case whose statements hold n.
func (c *checker) list(s *httpreq.Scope, n ast.Node) ast.Node {
	for at := c.parentsOf(s)[n]; at != nil; at = c.parentsOf(s)[at] {
		switch at.(type) {
		case *ast.BlockStmt, *ast.CaseClause, *ast.CommClause:
			return at
		}
	}

	return nil
}

func (c *checker) isAround(s *httpreq.Scope, list, n ast.Node) bool {
	for at := n; at != nil; at = c.parentsOf(s)[at] {
		if at == list {
			return true
		}
	}

	return false
}

func (c *checker) parentsOf(s *httpreq.Scope) map[ast.Node]ast.Node {
	if c.parents[s] == nil {
		c.parents[s] = map[ast.Node]ast.Node{}

		ast.PreorderStack(s.Decl, nil, func(n ast.Node, stack []ast.Node) bool {
			if len(stack) > 0 {
				c.parents[s][n] = stack[len(stack)-1]
			}

			return true
		})
	}

	return c.parents[s]
}

func (c *checker) holdsAbort(s *httpreq.Scope, in ast.Node) bool {
	for n := range ast.Preorder(in) {
		if call, ok := n.(*ast.CallExpr); ok && c.mayAbort(s, call) {
			return true
		}
	}

	return false
}

func (c *checker) isDeferred(s *httpreq.Scope, inner *ast.FuncLit, stop ast.Node) bool {
	for at := c.parentsOf(s)[inner]; at != nil && at != stop; at = c.parentsOf(s)[at] {
		if _, ok := at.(*ast.DeferStmt); ok {
			return true
		}
	}

	return false
}

// mayAbort reports c.Abort() and the other methods that do the same, and a function that gets the
// context and calls one. A function that nobody can see here may call it too.
func (c *checker) mayAbort(s *httpreq.Scope, call *ast.CallExpr) bool {
	if s.Info.Types[call.Fun].IsType() {
		return false
	}

	fn := typeutil.CalleeFunc(s.Info, call)
	if isContextMethod(fn) {
		return strings.HasPrefix(strings.ToLower(fn.Name()), "abort")
	}

	if !getsContext(s.Info, call) {
		return false
	}

	if fn == nil {
		return true
	}

	if strings.HasPrefix(strings.ToLower(fn.Name()), "abort") && c.scopes[fn.Origin()] == nil {
		return true
	}

	recv := fn.Signature().Recv()

	return recv != nil && types.IsInterface(recv.Type()) || c.behaviorOf(fn).Stops
}

func isNext(info *types.Info, call *ast.CallExpr) bool {
	fn := typeutil.CalleeFunc(info, call)

	return isContextMethod(fn) && fn.Name() == "Next"
}

func isContextMethod(fn *types.Func) bool {
	return fn != nil && fn.Signature().Recv() != nil && isContext(fn.Signature().Recv().Type())
}

func isContext(t types.Type) bool { return typeutil.IsNamedOrPtr(t, ginPath, "Context") }

// isHandler reports func(*gin.Context).
func isHandler(sig *types.Signature) bool {
	return sig.Params().Len() == 1 && isContext(sig.Params().At(0).Type()) && sig.Results().Len() == 0
}

// getsContext reports a call with a gin.Context among its arguments.
func getsContext(info *types.Info, call *ast.CallExpr) bool {
	return slices.ContainsFunc(call.Args, func(e ast.Expr) bool { return isContext(info.TypeOf(e)) })
}

// isWriter reports the c.Writer of a gin.Context.
func isWriter(info *types.Info, e ast.Expr) bool {
	sel, ok := ast.Unparen(e).(*ast.SelectorExpr)

	return ok && sel.Sel.Name == "Writer" && isContext(info.TypeOf(sel.X))
}
