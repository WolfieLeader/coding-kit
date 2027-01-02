// Package boundedio reports unbounded reads from untrusted HTTP bodies and
// gzip streams in non-test Go code.
//
// Specifically it flags:
//   - io.ReadAll / json.NewDecoder / json.UnmarshalRead / io.Copy (to non-Discard)
//     on (*http.Request).Body unless wrapped with http.MaxBytesReader or io.LimitReader.
//   - io.ReadAll / io.Copy on *compress/gzip.Reader, and on what compress/zlib or
//     compress/flate makes of a request's body, unless wrapped with
//     io.LimitReader or http.MaxBytesReader (decompression bomb defense).
//   - (*http.Request).ParseMultipartForm, (*http.Request).FormFile, Gin's
//     (*gin.Context).FormFile, and Echo's FormFile and MultipartForm unless a
//     body limit stands before them.
//
// A reader that hands on all that it gets, such as bufio.NewReader or
// io.TeeReader, is no limit. The body of Gin's c.Request and of Echo's
// c.Request() counts too.
//
// A limit counts when the function has it on every way to the read, or when each
// place that registers the function puts one in front (registered.go).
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
	"sync"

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
	registered := sync.OnceValue(func() *registrations { return findRegistrations(pass, files) })

	for _, file := range files {
		for _, decl := range file.Decls {
			c := checker{
				pass: pass, registered: registered, sends: sends(pass.TypesInfo, decl),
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

func isRequest(t types.Type) bool { return typeutil.IsNamedOrPtr(t, "net/http", "Request") }

type checker struct {
	pass       *analysis.Pass
	registered func() *registrations
	// sends says that the program made the request that the function at hand gets.
	sends bool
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
			inner.sends = c.sends || sends(c.pass.TypesInfo, n)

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

	return req != nil && !c.bounded[req] && !c.sends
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
	case c.isRaw(readerArg) && !c.registered().limit(call):
		c.pass.Reportf(readerArg.Pos(), "unbounded read of http.Request.Body; wrap it with http.MaxBytesReader, which fails with *http.MaxBytesError past the limit")
	}
}

// readsForm reports the methods that read a whole form. Echo's call those of net/http
// (github.com/labstack/echo/v5 v5.4.2 context.go:408-421).
func readsForm(fn *types.Func) bool {
	return typeutil.IsMethod(fn, "net/http", "Request", "ParseMultipartForm") ||
		typeutil.IsMethod(fn, "net/http", "Request", "FormFile") ||
		typeutil.IsMethod(fn, "github.com/gin-gonic/gin", "Context", "FormFile") ||
		slices.ContainsFunc([]string{"github.com/labstack/echo/v4", "github.com/labstack/echo/v5"}, func(echo string) bool {
			return typeutil.IsMethod(fn, echo, "Context", "FormFile") || typeutil.IsMethod(fn, echo, "Context", "MultipartForm")
		})
}

// checkForm reports r.ParseMultipartForm(n), r.FormFile(name), and those of Gin and Echo, which read
// all of the form and write to the disk what does not stay in memory
// (Go 1.27.5 src/net/http/request.go:1392-1395).
func (c *checker) checkForm(call *ast.CallExpr) {
	fn := typeutil.CalleeFunc(c.pass.TypesInfo, call)
	if !readsForm(fn) {
		return
	}

	sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr)
	if !ok {
		return
	}

	req := requestOwner(c.pass.TypesInfo, sel.X)
	if req != nil && !c.parsed[req] && !c.bounded[req] && !c.sends && !c.registered().limit(call) {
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
// c.Request.Body and c.Request().Body, when c is what a router makes of one.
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

// requestOwner returns the r of r, and the c of c.Request, of c.Request() and of c.
func requestOwner(info *types.Info, req ast.Expr) types.Object {
	owner := ast.Unparen(req)
	if call, ok := owner.(*ast.CallExpr); ok && len(call.Args) == 0 {
		owner = ast.Unparen(call.Fun)
	}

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
