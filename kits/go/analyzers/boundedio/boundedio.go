// Package boundedio reports unbounded reads from untrusted HTTP bodies and
// gzip streams in non-test Go code.
//
// Specifically it flags:
//   - io.ReadAll / json.NewDecoder / json.UnmarshalRead / io.Copy (to non-Discard)
//     on (*http.Request).Body unless wrapped with http.MaxBytesReader or io.LimitReader.
//   - io.ReadAll / io.Copy on *compress/gzip.Reader, and on what compress/zlib or
//     compress/flate makes of a request's body, unless wrapped with
//     io.LimitReader or http.MaxBytesReader (decompression bomb defense).
//   - (*http.Request).ParseMultipartForm, (*http.Request).FormFile, and Gin's
//     (*gin.Context).FormFile unless a body limit stands before them.
//
// A reader that hands on all that it gets, such as bufio.NewReader or
// io.TeeReader, is no limit. The body of Gin's c.Request counts too.
//
// A response is left out: the program picked the host, and most hosts it picks
// are its own or a vendor's fixed address. So is a request that the program
// sends: one from http.NewRequest, and the one that a RoundTrip gets. A body
// that was put back from memory has a size already.
//
// The messages do not prescribe io.LimitReader: it "stops with EOF after n
// bytes" (Go 1.27.5 src/io/io.go:458-459), so a body over the limit reads as
// shorter, corrupt data and no error. io.CopyN has the same gap: it returns nil
// once it copied n bytes, whatever follows (src/io/io.go:357-372).
// http.MaxBytesReader returns a *MaxBytesError for a read past the limit
// (src/net/http/request.go:1202-1205), so the messages name it for request
// bodies, and for a gzip stream a read of at most n+1 bytes that fails when the
// n+1st arrives.
package boundedio

import (
	"go/ast"
	"go/types"
	"maps"
	"slices"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports unbounded reads of HTTP request bodies and gzip readers.
var Analyzer = &analysis.Analyzer{
	Name: "boundedio",
	Doc:  "report unbounded reads of http.Request.Body and gzip.Reader",
	Run:  run,
}

func run(pass *analysis.Pass) (any, error) {
	files := slices.DeleteFunc(slices.Clone(pass.Files), func(f *ast.File) bool {
		return typeutil.IsGenerated(f) || typeutil.IsTestFile(pass, f)
	})
	limits := findLimits(pass, files)

	for _, file := range files {
		for _, decl := range file.Decls {
			c := checker{
				pass: pass, limits: limits, limited: limits.all || limits.functions[decl] || sends(pass.TypesInfo, decl),
				parsed: map[types.Object]bool{}, closures: map[types.Object]*closure{}, state: newState(),
			}
			c.check(decl)
		}
	}

	return nil, nil
}

// sends reports a function that gets a request and returns the response to it, such
// as a RoundTrip: the program made that request.
func sends(info *types.Info, fn ast.Node) bool {
	var sig *types.Signature

	switch fn := fn.(type) {
	case *ast.FuncDecl:
		sig, _ = info.Defs[fn.Name].Type().(*types.Signature)
	case *ast.FuncLit:
		sig, _ = info.TypeOf(fn).(*types.Signature)
	}

	return sig != nil && sig.Params().Len() > 0 && isRequest(sig.Params().At(sig.Params().Len()-1).Type()) &&
		sig.Results().Len() > 0 && typeutil.IsNamedOrPtr(sig.Results().At(0).Type(), "net/http", "Response")
}

// limits holds what http.MaxBytesHandler, a middleware of the package, or every
// caller limits before a function reads it.
type limits struct {
	info *types.Info
	// decls holds the package's own functions.
	decls map[types.Object]*ast.FuncDecl
	// functions holds the ones, declared or literal, that get a limited request.
	functions map[ast.Node]bool
	// limited holds the calls that get a request after the function around them limited it.
	limited map[*ast.CallExpr]bool
	// all says that any handler of the package may be one of them.
	all bool
	// wrapped holds the handlers that each middleware of the package gets, and isOpen the ones that may get others.
	wrapped map[next][]ast.Expr
	isOpen  map[types.Object]bool
}

func findLimits(pass *analysis.Pass, files []*ast.File) *limits {
	l := &limits{
		info: pass.TypesInfo, decls: map[types.Object]*ast.FuncDecl{}, functions: map[ast.Node]bool{}, limited: map[*ast.CallExpr]bool{},
	}

	for _, file := range files {
		for _, decl := range file.Decls {
			if fn, ok := decl.(*ast.FuncDecl); ok {
				l.decls[l.info.Defs[fn.Name]] = fn
			}
		}
	}

	l.findWrapped(files, pass.Pkg.Name() != "main")

	isLimiter := func(e ast.Expr) bool {
		id := typeutil.UsedIdent(e)
		fn, _ := l.info.Uses[id].(*types.Func)

		return typeutil.IsFunc(fn, "net/http", "MaxBytesHandler")
	}

	for _, file := range files {
		called := map[*ast.Ident]bool{}

		ast.PreorderStack(file, nil, func(n ast.Node, stack []ast.Node) bool {
			switch n := n.(type) {
			case *ast.CallExpr:
				if isLimiter(n.Fun) {
					called[typeutil.UsedIdent(n.Fun)] = true
					l.addNextHandler(pass.Pkg, n.Args[0], stack)
				}
			case *ast.Ident:
				// Kept under another name, it can wrap any handler.
				l.all = l.all || isLimiter(n) && !called[n]
			}

			return true
		})

		ast.PreorderStack(file, nil, func(n ast.Node, stack []ast.Node) bool {
			if assign, ok := n.(*ast.AssignStmt); ok && limitsBody(l.info, assign) {
				l.addNext(pass.Pkg, assign, stack)
			}

			return true
		})
	}

	if len(l.limited) > 0 {
		l.addHelpers(files, pass.Pkg.Name() != "main")
	}

	return l
}

// limitsBody reports r.Body = http.MaxBytesReader(w, r.Body, n) or io.LimitReader / &io.LimitedReader{}.
// It intentionally ignores in-memory replacements like io.NopCloser(bytes.NewReader(b)), which are not middleware limits.
func limitsBody(info *types.Info, assign *ast.AssignStmt) bool {
	return len(assign.Lhs) == 1 && requestBodyOwner(info, assign.Lhs[0]) != nil && isExplicitLimit(info, assign.Rhs[0])
}

func isExplicitLimit(info *types.Info, expr ast.Expr) bool {
	if t := info.TypeOf(expr); typeutil.IsNamedOrPtr(t, "io", "LimitedReader") {
		return true
	}

	call, ok := ast.Unparen(expr).(*ast.CallExpr)
	if !ok {
		return false
	}

	fn := typeutil.CalleeFunc(info, call)
	if typeutil.IsFunc(fn, "net/http", "MaxBytesReader") || typeutil.IsFunc(fn, "io", "LimitReader") {
		return true
	}

	if typeutil.IsFunc(fn, "io", "NopCloser") && len(call.Args) == 1 {
		return isExplicitLimit(info, call.Args[0])
	}

	return false
}

// innermost returns the last function of stack, and the parameters of each: true for those of that one, and false
// for those of the functions around it.
func (l *limits) innermost(stack []ast.Node) (around ast.Node, params map[types.Object]bool) {
	params = map[types.Object]bool{}

	for _, n := range slices.Backward(stack) {
		var typ *ast.FuncType

		switch fn := n.(type) {
		case *ast.FuncDecl:
			typ = fn.Type
		case *ast.FuncLit:
			typ = fn.Type
		default:
			continue
		}

		if around == nil {
			around = n
		}

		for _, field := range typ.Params.List {
			for _, name := range field.Names {
				params[l.info.Defs[name]] = n == around
			}
		}
	}

	return around, params
}

// addNext notes the calls that get the limited request, or a copy of it, after the limit. When one of
// them runs the next handler of a middleware, any handler of the package may be that one.
func (l *limits) addNext(pkg *types.Package, limit *ast.AssignStmt, stack []ast.Node) {
	around, params := l.innermost(stack)
	held := map[types.Object]bool{requestBodyOwner(l.info, limit.Lhs[0]): true}
	isHeld := func(e ast.Expr) bool {
		for n := range ast.Preorder(e) {
			if id, ok := n.(*ast.Ident); ok && held[l.info.Uses[id]] {
				return true
			}
		}

		return false
	}

	for n := range ast.Preorder(around) {
		switch n := n.(type) {
		case *ast.AssignStmt:
			for i := range min(len(n.Lhs), len(n.Rhs)) {
				if to, ok := n.Lhs[i].(*ast.Ident); ok && l.holdsRequest(n.Rhs[i]) {
					l.follow(l.info.ObjectOf(to), n.Rhs[i], held, n.Pos() > limit.End() && isHeld(n.Rhs[i]))
				}
			}
		case *ast.CallExpr:
			if n.Pos() > limit.End() && slices.ContainsFunc(l.requests(n), isHeld) {
				l.limited[n] = true

				if next := l.next(n, params, held); next != nil {
					l.addNextHandler(pkg, next, stack)
				}
			}
		}
	}
}

// follow notes which other variables hold the limited request: named, after named := r.WithContext(ctx),
// and c, when r := c.Request came before the limit.
func (l *limits) follow(to types.Object, from ast.Expr, held map[types.Object]bool, isLimited bool) {
	if isLimited && to != nil {
		held[to] = true
	}

	if field, ok := ast.Unparen(from).(*ast.SelectorExpr); ok && held[to] {
		if holder, ok := ast.Unparen(field.X).(*ast.Ident); ok {
			held[l.info.Uses[holder]] = true
		}
	}
}

// next returns the next of a middleware's next(w, r) and next.ServeHTTP(w, r), and the c of Gin's c.Next(). A function that gets the
// handler beside the request can run it on a request of its own, so there the limit must be on the one that it got.
// Another function that it gets, such as decode(r), is no handler.
func (l *limits) next(call *ast.CallExpr, params, held map[types.Object]bool) ast.Expr {
	next, isHandler := call.Fun, handles(l.info.TypeOf(call.Fun))

	if callee := typeutil.CalleeFunc(l.info, call); callee != nil {
		sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr)
		if !ok {
			return nil
		}

		next, isHandler = sel.X, isHandler && callee.Name() == "ServeHTTP" ||
			callee.Name() == "Next" && typeutil.IsNamedOrPtr(l.info.TypeOf(sel.X), "github.com/gin-gonic/gin", "Context")
	}

	if !isHandler {
		return nil
	}

	name := typeutil.UsedIdent(next)
	if name == nil {
		return nil
	}

	isBeside, isParam := params[l.info.Uses[name]]

	if !isParam || isBeside && !slices.ContainsFunc(slices.Collect(maps.Keys(held)), func(of types.Object) bool {
		_, isGiven := params[of]

		return isGiven
	}) {
		return nil
	}

	return next
}

// handles reports func(http.ResponseWriter, *http.Request), the type of an http.HandlerFunc and of each ServeHTTP.
func handles(t types.Type) bool {
	sig, ok := typeutil.Under[*types.Signature](t)

	return ok && sig.Results().Len() == 0 && sig.Params().Len() == 2 &&
		typeutil.IsNamedType(sig.Params().At(0).Type(), "net/http", "ResponseWriter") && isRequest(sig.Params().At(1).Type())
}

// use is a place that names a function, or a method of an interface that it may stand behind.
type use struct {
	in ast.Decl
	// passes says that it is a call with a request, and isLimited that the request has a limit there.
	passes, isLimited bool
}

func (l *limits) usesIn(files []*ast.File) map[*ast.FuncDecl][]use {
	uses := map[*ast.FuncDecl][]use{}

	for _, file := range files {
		for _, decl := range file.Decls {
			calls := map[*ast.Ident]*ast.CallExpr{}

			for n := range ast.Preorder(decl) {
				switch n := n.(type) {
				case *ast.CallExpr:
					calls[typeutil.UsedIdent(n.Fun)] = n
				case *ast.Ident:
					call := calls[n]
					for _, fn := range l.named(n) {
						uses[fn] = append(uses[fn], use{decl, call != nil && l.passesRequest(call), l.limited[call]})
					}
				}
			}
		}
	}

	return uses
}

// addHelpers adds the functions that get a limited request from every place that uses them. One that is
// passed on as a value can get any, and so can an exported one outside package main, from another package.
func (l *limits) addHelpers(files []*ast.File, canBeImported bool) {
	uses, helpers := l.usesIn(files), map[*ast.FuncDecl]bool{}
	isLimited := func(u use) bool { return u.isLimited || u.passes && l.functions[u.in] }

	if canBeImported {
		maps.DeleteFunc(uses, func(fn *ast.FuncDecl, _ []use) bool { return fn.Name.IsExported() })
	}

	// First those that some place hands a limited request, and then without those that another place doesn't.
	for again := true; again; {
		again = false

		for fn, places := range uses {
			if !l.functions[fn] && slices.ContainsFunc(places, isLimited) {
				l.functions[fn], helpers[fn], again = true, true, true
			}
		}
	}

	for again := true; again; {
		again = false

		for fn := range helpers {
			if slices.ContainsFunc(uses[fn], func(u use) bool { return !isLimited(u) }) {
				delete(helpers, fn)
				delete(l.functions, fn)

				again = true
			}
		}
	}
}

// named returns the functions of the package that a name can run. A ServeHTTP behind an interface
// is none of them: the server calls each one too.
func (l *limits) named(id *ast.Ident) []*ast.FuncDecl {
	fn, ok := l.info.Uses[id].(*types.Func)
	if !ok {
		return nil
	}

	if decl := l.decls[fn.Origin()]; decl != nil {
		return []*ast.FuncDecl{decl}
	}

	if !isInterfaceMethod(fn) || fn.Name() == "ServeHTTP" {
		return nil
	}

	return l.methods(fn.Name())
}

func (l *limits) methods(name string) []*ast.FuncDecl {
	return slices.DeleteFunc(slices.Collect(maps.Values(l.decls)), func(decl *ast.FuncDecl) bool {
		return decl.Recv == nil || decl.Name.Name != name
	})
}

// addHandler adds the function that handler calls. A mux, or a handler that
// comes in a variable, can call any.
func (l *limits) addHandler(pkg *types.Package, handler ast.Expr) {
	if call, ok := ast.Unparen(handler).(*ast.CallExpr); ok && l.info.Types[call.Fun].IsType() {
		handler = call.Args[0] // the f of http.HandlerFunc(f)
	}

	if lit, ok := ast.Unparen(handler).(*ast.FuncLit); ok {
		l.add(lit)

		return
	}

	var fn types.Object
	if id := typeutil.UsedIdent(handler); id != nil {
		fn = l.info.Uses[id]
	}

	if _, isFunc := fn.(*types.Func); !isFunc {
		fn, _, _ = types.LookupFieldOrMethod(l.info.TypeOf(handler), true, pkg, "ServeHTTP")
	}

	if decl := l.decls[fn]; decl != nil {
		l.add(decl)
	} else {
		l.all = true
	}
}

// next is a parameter of a middleware: that of limit(next), or that of the function which limit(n) returns.
type next struct {
	of      types.Object
	isInner bool
	param   int
}

// findWrapped notes which handlers the package gives to its own middleware: limit(upload), limit(10)(upload). One
// that is a value somewhere, or that another package can call, may get others.
func (l *limits) findWrapped(files []*ast.File, canBeImported bool) {
	l.wrapped, l.isOpen = map[next][]ast.Expr{}, map[types.Object]bool{}

	for _, file := range files {
		called := map[*ast.Ident]bool{}

		ast.PreorderStack(file, nil, func(n ast.Node, stack []ast.Node) bool {
			switch n := n.(type) {
			case *ast.CallExpr:
				name := typeutil.UsedIdent(n.Fun)
				if name == nil {
					break
				}

				of := l.info.Uses[name]
				called[name] = true

				for i, arg := range n.Args {
					l.wrapped[next{of, false, i}] = append(l.wrapped[next{of, false, i}], arg)
				}

				if outer, ok := stack[len(stack)-1].(*ast.CallExpr); ok && outer.Fun == ast.Expr(n) {
					for i, arg := range outer.Args {
						l.wrapped[next{of, true, i}] = append(l.wrapped[next{of, true, i}], arg)
					}
				}
			case *ast.Ident:
				if fn, ok := l.info.Uses[n].(*types.Func); ok && (!called[n] || canBeImported && fn.Exported()) {
					l.isOpen[fn] = true
				}
			}

			return true
		})
	}
}

// addNextHandler adds the handlers that a middleware gets, when handler is one of its parameters and the package
// shows each of them. Otherwise it is any handler of the package.
func (l *limits) addNextHandler(pkg *types.Package, handler ast.Expr, stack []ast.Node) {
	at, isParam := l.nextOf(handler, stack)
	if !isParam {
		l.addHandler(pkg, handler)

		return
	}

	given := l.wrapped[at]
	if len(given) == 0 || l.isOpen[at.of] {
		l.all = true
	}

	for _, handler := range given {
		l.addHandler(pkg, handler)
	}
}

// nextOf returns the place of a handler among the parameters of the middleware around it.
func (l *limits) nextOf(handler ast.Expr, stack []ast.Node) (next, bool) {
	fn, ok := stack[min(1, len(stack)-1)].(*ast.FuncDecl)
	name, isName := ast.Unparen(handler).(*ast.Ident)

	if !ok || !isName {
		return next{}, false
	}

	of, param := l.info.Defs[fn.Name], l.info.Uses[name]
	if i := paramAt(l.info, fn.Type, param); i >= 0 {
		return next{of, false, i}, true
	}

	for i, n := range stack {
		if ret, ok := n.(*ast.ReturnStmt); ok && i+1 < len(stack) {
			lit, isLit := stack[i+1].(*ast.FuncLit)
			if isLit && len(ret.Results) == 1 {
				at := paramAt(l.info, lit.Type, param)

				return next{of, true, at}, at >= 0
			}
		}
	}

	return next{}, false
}

func paramAt(info *types.Info, fn *ast.FuncType, param types.Object) int {
	at := 0

	for _, field := range fn.Params.List {
		for _, name := range field.Names {
			if info.Defs[name] == param {
				return at
			}

			at++
		}
	}

	return -1
}

// add adds fn, which http.MaxBytesHandler limits, and the functions it hands its request on to.
func (l *limits) add(fn ast.Node) {
	if l.functions[fn] {
		return
	}

	l.functions[fn] = true

	for n := range ast.Preorder(fn) {
		if call, ok := n.(*ast.CallExpr); ok {
			l.addCall(call)
		}
	}
}

// addCall adds the function that a call hands a request to. Behind an interface, that is each method
// of the package with that name. A handler or a function from elsewhere can be any.
func (l *limits) addCall(call *ast.CallExpr) {
	if !l.passesRequest(call) {
		return
	}

	callee := typeutil.CalleeFunc(l.info, call)
	if decl := l.decls[callee]; decl != nil {
		l.add(decl)
	} else if callee == nil || callee.Name() == "ServeHTTP" || callee.Name() == "Next" {
		l.all = true
	} else if isInterfaceMethod(callee) {
		for _, decl := range l.methods(callee.Name()) {
			l.add(decl)
		}
	}
}

func (l *limits) passesRequest(call *ast.CallExpr) bool { return len(l.requests(call)) > 0 }

// requests returns each request, or struct that holds one, that a call gets as an argument or as the
// value whose method it calls.
func (l *limits) requests(call *ast.CallExpr) []ast.Expr {
	given := slices.Clone(call.Args)
	if method, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr); ok {
		given = append(given, method.X)
	}

	return slices.DeleteFunc(given, func(e ast.Expr) bool { return !l.holdsRequest(e) })
}

// holdsRequest says whether e is a request, or a struct with a field that is one.
func (l *limits) holdsRequest(e ast.Expr) bool {
	t := l.info.TypeOf(e)
	if t == nil || isRequest(t) {
		return t != nil
	}

	if pointer, ok := t.Underlying().(*types.Pointer); ok {
		t = pointer.Elem()
	}

	if held, ok := t.Underlying().(*types.Struct); ok {
		for field := range held.Fields() {
			if isRequest(field.Type()) {
				return true
			}
		}
	}

	return false
}

func isRequest(t types.Type) bool { return typeutil.IsNamedOrPtr(t, "net/http", "Request") }

func isInterfaceMethod(fn *types.Func) bool {
	recv := fn.Signature().Recv()

	return recv != nil && types.IsInterface(recv.Type())
}

type checker struct {
	pass   *analysis.Pass
	limits *limits
	// limited says that a limit stands before the function at hand.
	limited bool
	// parsed holds each request whose form is read already.
	parsed map[types.Object]bool
	// closures holds the functions that a variable names.
	closures map[types.Object]*closure
	state
}

// closure is a function in the one at hand, and what its limits are on: limit := func() { r.Body = … }.
type closure struct {
	lit     *ast.FuncLit
	bounded map[types.Object]bool
}

// check walks a function, and the ones in it, in the order they are written.
func (c *checker) check(fn ast.Node) {
	atOnce := map[*ast.FuncLit]bool{}

	ast.Inspect(fn, func(n ast.Node) bool {
		if c.checkBranches(n) {
			return false
		}

		switch n := n.(type) {
		case *ast.FuncLit:
			if n == fn {
				return true
			}

			inner := *c
			inner.limited = c.limited || c.limits.functions[n] || sends(c.pass.TypesInfo, n)

			if !atOnce[n] {
				inner.state = c.clone()
			}

			inner.check(n)

			for _, named := range c.closures {
				if named.lit == n {
					named.bounded = inner.bounded
				}
			}

			return false
		case *ast.AssignStmt:
			for i := range min(len(n.Lhs), len(n.Rhs)) {
				c.record(n.Lhs[i], n.Rhs[i])
			}
		case *ast.ValueSpec:
			for i := range min(len(n.Names), len(n.Values)) {
				c.record(n.Names[i], n.Values[i])
			}
		case *ast.CallExpr:
			if lit, ok := ast.Unparen(n.Fun).(*ast.FuncLit); ok {
				atOnce[lit] = true
			}

			if named := c.closures[boundedTarget(c.pass.TypesInfo, n.Fun)]; named != nil {
				maps.Copy(c.bounded, named.bounded)
			}

			c.checkCall(n)
		}

		return true
	})
}

func (c *checker) record(target, value ast.Expr) {
	obj := boundedTarget(c.pass.TypesInfo, target)
	if obj == nil {
		return
	}

	if isBoundingCall(c.pass.TypesInfo, value) || isOwnRequest(c.pass.TypesInfo, value) {
		c.bounded[obj] = true
	}

	if lit, ok := ast.Unparen(value).(*ast.FuncLit); ok {
		c.closures[obj] = &closure{lit: lit}
	}

	if _, isVariable := ast.Unparen(target).(*ast.Ident); isVariable {
		c.raw[obj], c.inflated[obj], c.bodies[obj] = c.isRaw(value), c.isInflated(value), c.isOfBody(value)
	}
}

// isOwnRequest reports a request that the program makes.
func isOwnRequest(info *types.Info, e ast.Expr) bool {
	call, _ := ast.Unparen(e).(*ast.CallExpr)
	fn := typeutil.CalleeFunc(info, call)

	return typeutil.IsFunc(fn, "net/http", "NewRequest") || typeutil.IsFunc(fn, "net/http", "NewRequestWithContext")
}

// isOfBody says whether something in e comes from a request's body, limited or not.
func (c *checker) isOfBody(e ast.Expr) bool {
	for n := range ast.Preorder(e) {
		if part, ok := n.(ast.Expr); ok && requestBodyOwner(c.pass.TypesInfo, part) != nil {
			return true
		}

		if id, ok := n.(*ast.Ident); ok && c.bodies[c.pass.TypesInfo.Uses[id]] {
			return true
		}
	}

	return false
}

// isInflated says whether e decompresses a request's body with zlib or flate, whose readers have no type of their own.
func (c *checker) isInflated(e ast.Expr) bool {
	switch e := unwrapped(c.pass.TypesInfo, e).(type) {
	case *ast.Ident:
		return c.inflated[c.pass.TypesInfo.Uses[e]]
	case *ast.CallExpr:
		fn := typeutil.CalleeFunc(c.pass.TypesInfo, e)
		inflates := slices.ContainsFunc([]string{"NewReader", "NewReaderDict"}, func(name string) bool {
			return typeutil.IsFunc(fn, "compress/zlib", name) || typeutil.IsFunc(fn, "compress/flate", name)
		})

		return inflates && c.isOfBody(e.Args[0])
	}

	return false
}

// unwrapped returns the reader that others only hand on: r.Body in bufio.NewReader(r.Body).
func unwrapped(info *types.Info, e ast.Expr) ast.Expr {
	for {
		e = ast.Unparen(e)

		call, _ := e.(*ast.CallExpr)

		fn := typeutil.CalleeFunc(info, call)
		if !typeutil.IsFunc(fn, "bufio", "NewReader") && !typeutil.IsFunc(fn, "bufio", "NewReaderSize") &&
			!typeutil.IsFunc(fn, "io", "TeeReader") && !typeutil.IsFunc(fn, "io", "NopCloser") {
			return e
		}

		e = call.Args[0]
	}
}

// isRaw says whether e is a request's body that no limit stands before.
func (c *checker) isRaw(e ast.Expr) bool {
	e = unwrapped(c.pass.TypesInfo, e)
	if id, ok := e.(*ast.Ident); ok {
		return c.raw[c.pass.TypesInfo.Uses[id]]
	}

	req := requestBodyOwner(c.pass.TypesInfo, e)

	return req != nil && !c.bounded[req] && !c.limited
}

func boundedTarget(info *types.Info, lhs ast.Expr) types.Object {
	switch target := ast.Unparen(lhs).(type) {
	case *ast.SelectorExpr:
		return requestBodyOwner(info, target)
	case *ast.Ident:
		if obj := info.Defs[target]; obj != nil {
			return obj
		}

		return info.Uses[target]
	}

	return nil
}

// isBoundingCall reports a reader with a limit, and one of bytes that are in memory already.
func isBoundingCall(info *types.Info, expr ast.Expr) bool {
	if t := info.TypeOf(expr); typeutil.IsNamedOrPtr(t, "io", "LimitedReader") || typeutil.IsNamedOrPtr(t, "bytes", "Reader") ||
		typeutil.IsNamedOrPtr(t, "bytes", "Buffer") || typeutil.IsNamedOrPtr(t, "strings", "Reader") {
		return true
	}

	call, ok := ast.Unparen(expr).(*ast.CallExpr)
	if !ok {
		return false
	}

	fn := typeutil.CalleeFunc(info, call)
	if typeutil.IsFunc(fn, "net/http", "MaxBytesReader") || typeutil.IsFunc(fn, "io", "LimitReader") {
		return true
	}

	if typeutil.IsFunc(fn, "io", "NopCloser") && len(call.Args) == 1 {
		return isBoundingCall(info, call.Args[0])
	}

	return false
}

// readAtMost is the fix for a reader with no http.ResponseWriter behind it.
// io.LimitReader alone truncates without an error, so the fix reads one byte
// past the limit to tell a full body from a cut one.
const readAtMost = "read at most n+1 bytes (io.LimitReader(r, n+1)) and return an error when more than n arrive"

func (c *checker) checkCall(call *ast.CallExpr) {
	info := c.pass.TypesInfo
	c.checkForm(call)

	readerArg := readTarget(info, typeutil.CalleeFunc(info, call), call)
	if readerArg == nil {
		return
	}

	switch {
	case typeutil.IsNamedOrPtr(info.TypeOf(unwrapped(info, readerArg)), "compress/gzip", "Reader"):
		c.pass.Reportf(readerArg.Pos(), "unbounded read of *gzip.Reader risks decompression bombs; "+readAtMost)
	case c.isInflated(readerArg):
		c.pass.Reportf(readerArg.Pos(), "unbounded read of a decompressed request body risks decompression bombs; "+readAtMost)
	case c.isRaw(readerArg):
		c.pass.Reportf(readerArg.Pos(), "unbounded read of http.Request.Body; wrap it with http.MaxBytesReader, which fails with *http.MaxBytesError past the limit")
	}
}

// checkForm reports r.ParseMultipartForm(n), r.FormFile(name), and Gin's FormFile, which read
// all of the form and write to the disk what does not stay in memory
// (Go 1.27.5 src/net/http/request.go:1392-1395).
func (c *checker) checkForm(call *ast.CallExpr) {
	fn := typeutil.CalleeFunc(c.pass.TypesInfo, call)
	if !typeutil.IsMethod(fn, "net/http", "Request", "ParseMultipartForm") &&
		!typeutil.IsMethod(fn, "net/http", "Request", "FormFile") &&
		!typeutil.IsMethod(fn, "github.com/gin-gonic/gin", "Context", "FormFile") {
		return
	}

	sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr)
	if !ok {
		return
	}

	req := requestOwner(c.pass.TypesInfo, sel.X)
	if req != nil && !c.parsed[req] && !c.bounded[req] && !c.limited {
		c.pass.Reportf(call.Pos(), "%s reads the whole body, and writes to the disk what it doesn't keep in memory: "+
			"set r.Body = http.MaxBytesReader(w, r.Body, n) before it", fn.Name())
	}

	c.parsed[req] = true
}

func readTarget(info *types.Info, fn *types.Func, call *ast.CallExpr) ast.Expr {
	if fn == nil {
		return nil
	}

	switch {
	case typeutil.IsFunc(fn, "io", "ReadAll"), typeutil.IsFunc(fn, "encoding/json", "NewDecoder"),
		typeutil.IsFunc(fn, "encoding/xml", "NewDecoder"), typeutil.IsFunc(fn, "encoding/gob", "NewDecoder"),
		fn.Name() == "ReadFrom" && fn.Signature().Recv() != nil && len(call.Args) == 1:
		return call.Args[0]
	case typeutil.IsFunc(fn, "encoding/json/v2", "UnmarshalRead") && len(call.Args) >= 2:
		return call.Args[0]
	case typeutil.IsFunc(fn, "encoding/json/jsontext", "NewDecoder") && len(call.Args) >= 1:
		return call.Args[0]
	case (typeutil.IsFunc(fn, "io", "Copy") || typeutil.IsFunc(fn, "io", "CopyBuffer")) && len(call.Args) >= 2 && !isIODiscard(info, call.Args[0]):
		return call.Args[1]
	default:
		return nil
	}
}

// requestBodyOwner returns the r of r.Body, when r is an http.Request, and the c of
// c.Request.Body, when c is what a router makes of one.
func requestBodyOwner(info *types.Info, expr ast.Expr) types.Object {
	sel, ok := ast.Unparen(expr).(*ast.SelectorExpr)
	if !ok || sel.Sel.Name != "Body" {
		return nil
	}

	if !typeutil.IsNamedOrPtr(info.TypeOf(sel.X), "net/http", "Request") {
		return nil
	}

	return requestOwner(info, sel.X)
}

// requestOwner returns the r of r, and the c of c.Request and of c.
func requestOwner(info *types.Info, req ast.Expr) types.Object {
	owner := ast.Unparen(req)
	if router, isField := owner.(*ast.SelectorExpr); isField && httpreq.IsRequest(info.TypeOf(router.X)) {
		owner = ast.Unparen(router.X)
	}

	id, ok := owner.(*ast.Ident)
	if !ok {
		return nil
	}

	return info.Uses[id]
}

func isIODiscard(info *types.Info, expr ast.Expr) bool {
	sel, ok := ast.Unparen(expr).(*ast.SelectorExpr)
	if !ok || sel.Sel.Name != "Discard" {
		return false
	}

	obj := info.Uses[sel.Sel]

	return obj != nil && obj.Pkg() != nil && obj.Pkg().Path() == "io"
}
