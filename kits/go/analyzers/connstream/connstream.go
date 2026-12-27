// Package connstream reports a stream decoder, io.ReadAll, or a bufio.Reader's
// ReadString or ReadBytes, reading straight from a network connection, where the
// peer decides how much is read.
//
// encoding/json, encoding/json/jsontext, encoding/gob and encoding/xml
// decoders buffer a whole value before they return it, so a peer that sends
// one endless value fills memory. Go 1.27.5 has no byte limit on a decoder:
// jsontext.WithByteLimit is still commented out
// (src/encoding/json/jsontext/options.go:272-304). A connection is a value
// whose type has the net.Conn methods Read, LocalAddr, RemoteAddr and
// SetReadDeadline, read directly or through bufio.NewReader(conn). A type that
// embeds a connection and has a Read of its own can count there, so it is none.
package connstream

import (
	"go/ast"
	"go/types"
	"slices"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports unbounded stream reads from network connections.
var Analyzer = &analysis.Analyzer{
	Name:     "connstream",
	Doc:      "report json, gob and xml decoders, io.ReadAll and bufio's ReadString reading straight from a net.Conn",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

const (
	decoderMessage = "a decoder on a raw connection buffers as much as the peer sends: read each message as a " +
		"length-prefixed frame capped at a maximum and decode the frame, or, for one message per connection, " +
		"read from io.LimitReader(conn, max)"
	readAllMessage = "io.ReadAll on a raw connection reads as much as the peer sends: read at most n+1 bytes " +
		"(io.LimitReader(conn, n+1)) and return an error when more than n arrive"
	lineMessage = " on a raw connection keeps all that the peer sends before the delimiter: use ReadSlice, which fails " +
		"with bufio.ErrBufferFull once the buffer is full, or a bufio.Scanner"
)

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		insp.WithStack([]ast.Node{(*ast.File)(nil), (*ast.CallExpr)(nil)}, func(n ast.Node, push bool, stack []ast.Node) bool {
			if !push {
				return false
			}

			if f, isFile := n.(*ast.File); isFile {
				return !typeutil.IsGenerated(f) && !typeutil.IsTestFile(pass, f)
			}

			call, _ := n.(*ast.CallExpr)
			fn := typeutil.CalleeFunc(pass.TypesInfo, call)

			var message string

			switch {
			case typeutil.IsMethod(fn, "bufio", "Reader", "ReadString"), typeutil.IsMethod(fn, "bufio", "Reader", "ReadBytes"):
				if sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr); ok && fromConn(pass.TypesInfo, sel.X, stack[1], nil) {
					pass.Report(analysis.Diagnostic{Pos: call.Pos(), Message: fn.Name() + lineMessage})
				}

				return true
			case typeutil.IsFunc(fn, "io", "ReadAll"):
				message = readAllMessage
			case typeutil.IsFunc(fn, "encoding/json", "NewDecoder"), typeutil.IsFunc(fn, "encoding/json/jsontext", "NewDecoder"),
				typeutil.IsFunc(fn, "encoding/json/v2", "UnmarshalRead"), typeutil.IsFunc(fn, "encoding/gob", "NewDecoder"),
				typeutil.IsFunc(fn, "encoding/xml", "NewDecoder"):
				message = decoderMessage
			default:
				return true
			}

			if len(call.Args) > 0 && fromConn(pass.TypesInfo, call.Args[0], stack[1], nil) {
				pass.Report(analysis.Diagnostic{Pos: call.Pos(), Message: message})
			}

			return true
		})
	})
}

// fromConn says whether e is a connection, bufio.NewReader of one, or a variable
// that decl gives nothing else. seen holds the variables on the way to e.
func fromConn(info *types.Info, e ast.Expr, decl ast.Node, seen []types.Object) bool {
	e = ast.Unparen(e)
	if isConn(info.TypeOf(e)) {
		return true
	}

	switch e := e.(type) {
	case *ast.CallExpr:
		fn := typeutil.CalleeFunc(info, e)
		handsOn := typeutil.IsFunc(fn, "bufio", "NewReader") || typeutil.IsFunc(fn, "bufio", "NewReaderSize") || info.Types[e.Fun].IsType()

		return handsOn && len(e.Args) > 0 && fromConn(info, e.Args[0], decl, seen)
	case *ast.Ident:
		obj := info.Uses[e]
		if obj == nil || slices.Contains(seen, obj) {
			return obj != nil // r = bufio.NewReader(r): as sure as the rest of r
		}

		values := given(info, decl, obj)

		return len(values) > 0 && !slices.ContainsFunc(values, func(value ast.Expr) bool {
			return !fromConn(info, value, decl, append(seen, obj))
		})
	}

	return false
}

// given returns what decl gives to obj.
func given(info *types.Info, decl ast.Node, obj types.Object) []ast.Expr {
	var values []ast.Expr

	for n := range ast.Preorder(decl) {
		switch n := n.(type) {
		case *ast.AssignStmt:
			for i, name := range n.Lhs {
				if id, ok := name.(*ast.Ident); ok && info.ObjectOf(id) == obj {
					values = append(values, n.Rhs[min(i, len(n.Rhs)-1)])
				}
			}
		case *ast.ValueSpec:
			for i, name := range n.Names {
				if len(n.Values) > 0 && info.Defs[name] == obj {
					values = append(values, n.Values[min(i, len(n.Values)-1)])
				}
			}
		}
	}

	return values
}

// isConn says whether t has the methods that mark a net.Conn.
func isConn(t types.Type) bool {
	base := types.Unalias(t)
	if ptr, isPointer := base.(*types.Pointer); isPointer {
		base = types.Unalias(ptr.Elem())
	}

	methods := types.NewMethodSet(base)
	if !types.IsInterface(base) {
		methods = types.NewMethodSet(types.NewPointer(base))
	}

	for _, name := range []string{"Read", "LocalAddr", "RemoteAddr", "SetReadDeadline"} {
		if methods.Lookup(nil, name) == nil {
			return false
		}
	}

	return !countsItself(base, methods.Lookup(nil, "Read"))
}

// countsItself reports a type that embeds a connection, and whose Read is its own.
func countsItself(t types.Type, read *types.Selection) bool {
	str, ok := typeutil.Under[*types.Struct](t)
	if !ok || len(read.Index()) > 1 {
		return false
	}

	for field := range str.Fields() {
		if field.Embedded() && isConn(field.Type()) {
			return true
		}
	}

	return false
}
