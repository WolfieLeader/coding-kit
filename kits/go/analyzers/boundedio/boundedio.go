// Package boundedio reports unbounded reads from untrusted HTTP bodies and
// gzip streams in non-test Go code.
//
// Specifically it flags:
//   - io.ReadAll / json.NewDecoder / json.UnmarshalRead / io.Copy (to non-Discard)
//     on (*http.Request).Body unless wrapped with http.MaxBytesReader or io.LimitReader.
//   - io.ReadAll / io.Copy on *compress/gzip.Reader unless wrapped with
//     io.LimitReader or http.MaxBytesReader (decompression bomb defense).
//
// A response is left out: the program picked the host, and most hosts it picks
// are its own or a vendor's fixed address.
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

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports unbounded reads of HTTP request bodies and gzip readers.
var Analyzer = &analysis.Analyzer{
	Name: "boundedio",
	Doc:  "report unbounded reads of http.Request.Body and gzip.Reader",
	Run:  run,
}

func run(pass *analysis.Pass) (any, error) {
	limited := limitsHandlers(pass)

	for _, file := range pass.Files {
		if typeutil.IsGenerated(file) || typeutil.IsTestFile(pass, file) {
			continue
		}

		for _, decl := range file.Decls {
			c := checker{pass, limited, map[types.Object]bool{}, map[types.Object]bool{}}
			c.check(decl)
		}
	}

	return nil, nil
}

// limitsHandlers says whether the package puts its handlers behind
// http.MaxBytesHandler, which limits every body before a handler reads it.
func limitsHandlers(pass *analysis.Pass) bool {
	return slices.ContainsFunc(slices.Collect(maps.Values(pass.TypesInfo.Uses)), func(obj types.Object) bool {
		fn, ok := obj.(*types.Func)

		return ok && typeutil.IsFunc(fn, "net/http", "MaxBytesHandler")
	})
}

type checker struct {
	pass *analysis.Pass
	// limited says that a limit stands before every handler of the package.
	limited bool
	// bounded holds each request whose Body, and each variable that, got a limit.
	bounded map[types.Object]bool
	// raw holds each variable that is a request's body without one.
	raw map[types.Object]bool
}

// check walks a declaration in the order it is written, functions in it
// included: they run after the limit that stands above them.
func (c *checker) check(decl ast.Decl) {
	ast.Inspect(decl, func(n ast.Node) bool {
		switch n := n.(type) {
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

	if isBoundingCall(c.pass.TypesInfo, value) {
		c.bounded[obj] = true
	}

	if _, isVariable := ast.Unparen(target).(*ast.Ident); isVariable {
		c.raw[obj] = c.isRaw(value)
	}
}

// isRaw says whether e is a request's body that no limit stands before.
func (c *checker) isRaw(e ast.Expr) bool {
	if id, ok := ast.Unparen(e).(*ast.Ident); ok {
		return c.raw[c.pass.TypesInfo.Uses[id]]
	}

	req := requestBodyOwner(c.pass.TypesInfo, e)

	return req != nil && !c.bounded[req] && !c.limited
}

func boundedTarget(info *types.Info, lhs ast.Expr) types.Object {
	switch target := ast.Unparen(lhs).(type) {
	case *ast.SelectorExpr:
		if target.Sel.Name != "Body" {
			return nil
		}

		if id, ok := ast.Unparen(target.X).(*ast.Ident); ok {
			return info.Uses[id]
		}
	case *ast.Ident:
		if obj := info.Defs[target]; obj != nil {
			return obj
		}

		return info.Uses[target]
	}

	return nil
}

func isBoundingCall(info *types.Info, expr ast.Expr) bool {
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

	if typeutil.IsNamedOrPtr(info.TypeOf(readerArg), "compress/gzip", "Reader") {
		c.pass.Reportf(readerArg.Pos(), "unbounded read of *gzip.Reader risks decompression bombs; "+readAtMost)
	} else if c.isRaw(readerArg) {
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

// requestBodyOwner returns the r of r.Body, when r is an http.Request.
func requestBodyOwner(info *types.Info, expr ast.Expr) types.Object {
	sel, ok := ast.Unparen(expr).(*ast.SelectorExpr)
	if !ok || sel.Sel.Name != "Body" {
		return nil
	}

	if !typeutil.IsNamedOrPtr(info.TypeOf(sel.X), "net/http", "Request") {
		return nil
	}

	id, ok := ast.Unparen(sel.X).(*ast.Ident)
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
