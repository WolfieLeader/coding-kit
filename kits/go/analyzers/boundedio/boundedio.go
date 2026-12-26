// Package boundedio reports unbounded reads from untrusted HTTP bodies and
// gzip streams in non-test Go code.
//
// Specifically it flags:
//   - io.ReadAll / json.NewDecoder / json.UnmarshalRead / io.Copy (to non-Discard)
//     on (*http.Request).Body unless wrapped with http.MaxBytesReader or io.LimitReader.
//   - io.ReadAll / io.Copy on *compress/gzip.Reader, and on what compress/zlib or
//     compress/flate makes of a request's body, unless wrapped with
//     io.LimitReader or http.MaxBytesReader (decompression bomb defense).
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
				bounded: map[types.Object]bool{}, raw: map[types.Object]bool{}, inflated: map[types.Object]bool{}, bodies: map[types.Object]bool{},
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

// limits holds what http.MaxBytesHandler, or a middleware of the package, limits
// before a handler reads it.
type limits struct {
	info *types.Info
	// decls holds the package's own functions.
	decls map[types.Object]*ast.FuncDecl
	// functions holds the ones, declared or literal, that get a limited request.
	functions map[ast.Node]bool
	// all says that any handler of the package may be one of them.
	all bool
}

func findLimits(pass *analysis.Pass, files []*ast.File) *limits {
	l := &limits{info: pass.TypesInfo, decls: map[types.Object]*ast.FuncDecl{}, functions: map[ast.Node]bool{}}

	for _, file := range files {
		for _, decl := range file.Decls {
			if fn, ok := decl.(*ast.FuncDecl); ok {
				l.decls[l.info.Defs[fn.Name]] = fn
			}
		}
	}

	isLimiter := func(e ast.Expr) bool {
		id := typeutil.UsedIdent(e)
		fn, _ := l.info.Uses[id].(*types.Func)

		return typeutil.IsFunc(fn, "net/http", "MaxBytesHandler")
	}

	for _, file := range files {
		called := map[*ast.Ident]bool{}

		ast.Inspect(file, func(n ast.Node) bool {
			switch n := n.(type) {
			case *ast.CallExpr:
				if isLimiter(n.Fun) {
					called[typeutil.UsedIdent(n.Fun)] = true
					l.addHandler(pass.Pkg, n.Args[0])
				}
			case *ast.Ident:
				// Kept under another name, it can wrap any handler.
				l.all = l.all || isLimiter(n) && !called[n]
			}

			return true
		})

		ast.PreorderStack(file, nil, func(n ast.Node, stack []ast.Node) bool {
			if assign, ok := n.(*ast.AssignStmt); ok && limitsBody(l.info, assign) {
				l.addNext(assign, stack)
			}

			return true
		})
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

// addNext adds what the function around a limit hands its request on to, once it has set it.
// Only a real middleware (calling a handler parameter's ServeHTTP or Gin's c.Next) marks the whole package limited.
func (l *limits) addNext(limit ast.Node, stack []ast.Node) {
	middlewareParams := map[types.Object]bool{}
	for _, around := range slices.Backward(stack) {
		var params *ast.FieldList
		switch fn := around.(type) {
		case *ast.FuncDecl:
			params = fn.Type.Params
		case *ast.FuncLit:
			params = fn.Type.Params
		}
		if params != nil {
			for _, field := range params.List {
				for _, name := range field.Names {
					if obj := l.info.Defs[name]; obj != nil {
						middlewareParams[obj] = true
					}
				}
			}
		}
	}

	for _, around := range slices.Backward(stack) {
		switch around.(type) {
		case *ast.FuncDecl, *ast.FuncLit:
			for n := range ast.Preorder(around) {
				if call, ok := n.(*ast.CallExpr); ok && call.Pos() > limit.End() {
					l.addNextCall(call, middlewareParams)
				}
			}

			return
		}
	}
}

func (l *limits) addNextCall(call *ast.CallExpr, middlewareParams map[types.Object]bool) {
	if !l.passesRequest(call) {
		return
	}

	callee := typeutil.CalleeFunc(l.info, call)
	if decl := l.decls[callee]; decl != nil {
		l.add(decl, false)
		return
	}

	if callee != nil && callee.Name() == "Next" {
		if sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr); ok &&
			typeutil.IsNamedOrPtr(l.info.TypeOf(sel.X), "github.com/gin-gonic/gin", "Context") {
			l.all = true
		}
		return
	}

	if callee != nil && callee.Name() == "ServeHTTP" {
		if sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr); ok {
			if id := typeutil.UsedIdent(sel.X); id != nil && middlewareParams[l.info.Uses[id]] {
				l.all = true
			}
		}
		return
	}

	if callee == nil {
		if id := typeutil.UsedIdent(call.Fun); id != nil && middlewareParams[l.info.Uses[id]] {
			l.all = true
		}
	}
}

// addHandler adds the function that handler calls. A mux, or a handler that
// comes in a variable, can call any.
func (l *limits) addHandler(pkg *types.Package, handler ast.Expr) {
	if call, ok := ast.Unparen(handler).(*ast.CallExpr); ok && l.info.Types[call.Fun].IsType() {
		handler = call.Args[0] // the f of http.HandlerFunc(f)
	}

	if lit, ok := ast.Unparen(handler).(*ast.FuncLit); ok {
		l.add(lit, true)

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
		l.add(decl, true)
	} else {
		l.all = true
	}
}

// add adds fn and the functions it hands its request on to.
func (l *limits) add(fn ast.Node, allowAll bool) {
	if l.functions[fn] {
		return
	}

	l.functions[fn] = true

	for n := range ast.Preorder(fn) {
		if call, ok := n.(*ast.CallExpr); ok {
			l.addCall(call, allowAll)
		}
	}
}

// addCall adds the function that a call hands a request to. Behind an interface, that is each method
// of the package with that name. A handler or a function from elsewhere can be any when allowAll is set.
func (l *limits) addCall(call *ast.CallExpr, allowAll bool) {
	if !l.passesRequest(call) {
		return
	}

	callee := typeutil.CalleeFunc(l.info, call)
	if decl := l.decls[callee]; decl != nil {
		l.add(decl, allowAll)
	} else if allowAll && (callee == nil || callee.Name() == "ServeHTTP" || callee.Name() == "Next") {
		l.all = true
	} else if isInterfaceMethod(callee) {
		for _, decl := range l.decls {
			if decl.Recv != nil && decl.Name.Name == callee.Name() {
				l.add(decl, allowAll)
			}
		}
	}
}

// passesRequest says whether a call gets a request, or a struct that holds one, as an argument or as the
// value whose method it calls.
func (l *limits) passesRequest(call *ast.CallExpr) bool {
	if method, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr); ok && l.holdsRequest(method.X) {
		return true
	}

	return slices.ContainsFunc(call.Args, l.holdsRequest)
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
	// bounded holds each request whose Body, and each variable that, got a limit.
	bounded map[types.Object]bool
	// raw holds each variable that is a request's body without one.
	raw map[types.Object]bool
	// bodies holds each variable made of a request's body, and inflated the ones that decompress it.
	bodies, inflated map[types.Object]bool
}

// check walks a function, and the ones in it, in the order they are written.
func (c *checker) check(fn ast.Node) {
	ast.Inspect(fn, func(n ast.Node) bool {
		switch n := n.(type) {
		case *ast.FuncLit:
			if n == fn {
				return true
			}

			inner := *c
			inner.limited = c.limited || c.limits.functions[n] || sends(c.pass.TypesInfo, n)
			inner.check(n)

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

	owner := ast.Unparen(sel.X)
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
