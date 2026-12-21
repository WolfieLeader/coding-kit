// Package boundedio reports unbounded reads from untrusted HTTP bodies and
// gzip streams in non-test Go code.
//
// Specifically it flags:
//   - io.ReadAll / json.NewDecoder / json.UnmarshalRead / io.Copy (to non-Discard)
//     on (*http.Request).Body unless wrapped with http.MaxBytesReader or io.LimitReader.
//   - io.ReadAll on (*http.Response).Body unless wrapped with io.LimitReader.
//   - io.ReadAll / io.Copy on *compress/gzip.Reader unless wrapped with
//     io.LimitReader or http.MaxBytesReader (decompression bomb defense).
//
// The messages do not prescribe io.LimitReader: it "stops with EOF after n
// bytes" (Go 1.27.5 src/io/io.go:458-459), so a body over the limit reads as
// shorter, corrupt data and no error. io.CopyN has the same gap: it returns nil
// once it copied n bytes, whatever follows (src/io/io.go:357-372).
// http.MaxBytesReader returns a *MaxBytesError for a read past the limit
// (src/net/http/request.go:1202-1205), so the messages name it for request
// bodies, and for the rest a read of at most n+1 bytes that fails when the
// n+1st arrives.
package boundedio

import (
	"go/ast"
	"go/types"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports unbounded reads of HTTP request/response bodies and gzip readers.
var Analyzer = &analysis.Analyzer{
	Name:     "boundedio",
	Doc:      "report unbounded reads of http.Request.Body, http.Response.Body, and gzip.Reader",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		nodes := []ast.Node{
			(*ast.File)(nil),
			(*ast.FuncDecl)(nil),
			(*ast.FuncLit)(nil),
		}

		insp.WithStack(nodes, func(n ast.Node, push bool, _ []ast.Node) bool {
			if !push {
				return false
			}

			switch node := n.(type) {
			case *ast.File:
				return !typeutil.IsGenerated(node) && !typeutil.IsTestFile(pass, node)
			case *ast.FuncDecl:
				if node.Body != nil {
					checkBody(pass, node.Body)
				}
			case *ast.FuncLit:
				if node.Body != nil {
					checkBody(pass, node.Body)
				}
			}

			return true
		})
	})
}

func checkBody(pass *analysis.Pass, body *ast.BlockStmt) {
	boundedBodies := map[types.Object]bool{}

	// Walk statements inside this function body without descending into nested
	// closures (each closure is analyzed independently by the outer inspector).
	ast.Inspect(body, func(n ast.Node) bool {
		if _, isLit := n.(*ast.FuncLit); isLit {
			return false
		}

		if assign, ok := n.(*ast.AssignStmt); ok {
			recordBounded(pass.TypesInfo, assign, boundedBodies)
		}

		if call, ok := n.(*ast.CallExpr); ok {
			checkCall(pass, call, boundedBodies)
		}

		return true
	})
}

func recordBounded(info *types.Info, assign *ast.AssignStmt, bounded map[types.Object]bool) {
	limit := min(len(assign.Lhs), len(assign.Rhs))
	for i := range limit {
		if !isBoundingCall(info, assign.Rhs[i]) {
			continue
		}

		if obj := boundedTarget(info, assign.Lhs[i]); obj != nil {
			bounded[obj] = true
		}
	}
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

func checkCall(pass *analysis.Pass, call *ast.CallExpr, bounded map[types.Object]bool) {
	fn := typeutil.CalleeFunc(pass.TypesInfo, call)
	readerArg, isReadAll := readTarget(pass.TypesInfo, fn, call)
	if readerArg == nil || isBoundingCall(pass.TypesInfo, readerArg) {
		return
	}

	if typeutil.IsNamedOrPtr(pass.TypesInfo.TypeOf(readerArg), "compress/gzip", "Reader") {
		pass.Reportf(readerArg.Pos(), "unbounded read of *gzip.Reader risks decompression bombs; "+readAtMost)

		return
	}

	if reqObj := httpBodyOwner(pass.TypesInfo, readerArg, "Request"); reqObj != nil && !bounded[reqObj] {
		pass.Reportf(readerArg.Pos(), "unbounded read of http.Request.Body; wrap it with http.MaxBytesReader, which fails with *http.MaxBytesError past the limit")

		return
	}

	if isReadAll {
		if respObj := httpBodyOwner(pass.TypesInfo, readerArg, "Response"); respObj != nil && !bounded[respObj] {
			pass.Reportf(readerArg.Pos(), "unbounded io.ReadAll on http.Response.Body; "+readAtMost)
		}
	}
}

func readTarget(info *types.Info, fn *types.Func, call *ast.CallExpr) (ast.Expr, bool) {
	if fn == nil {
		return nil, false
	}

	switch {
	case typeutil.IsFunc(fn, "io", "ReadAll") && len(call.Args) == 1:
		return call.Args[0], true
	case typeutil.IsFunc(fn, "encoding/json", "NewDecoder") && len(call.Args) == 1:
		return call.Args[0], false
	case typeutil.IsFunc(fn, "encoding/json/v2", "UnmarshalRead") && len(call.Args) >= 2:
		return call.Args[0], false
	case typeutil.IsFunc(fn, "encoding/json/jsontext", "NewDecoder") && len(call.Args) >= 1:
		return call.Args[0], false
	case typeutil.IsFunc(fn, "io", "Copy") && len(call.Args) == 2 && !isIODiscard(info, call.Args[0]):
		return call.Args[1], false
	default:
		return nil, false
	}
}

func httpBodyOwner(info *types.Info, expr ast.Expr, typeName string) types.Object {
	sel, ok := ast.Unparen(expr).(*ast.SelectorExpr)
	if !ok || sel.Sel.Name != "Body" {
		return nil
	}

	if !typeutil.IsNamedOrPtr(info.TypeOf(sel.X), "net/http", typeName) {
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
