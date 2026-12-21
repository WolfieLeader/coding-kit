// Package connstream reports a stream decoder, or io.ReadAll, reading straight
// from a network connection, where the peer decides how much is read.
//
// encoding/json, encoding/json/jsontext, encoding/gob and encoding/xml
// decoders buffer a whole value before they return it, so a peer that sends
// one endless value fills memory. Go 1.27.5 has no byte limit on a decoder:
// jsontext.WithByteLimit is still commented out
// (src/encoding/json/jsontext/options.go:272-304). A connection is a value
// whose type has the net.Conn methods Read, LocalAddr, RemoteAddr and
// SetReadDeadline, read directly or through bufio.NewReader(conn).
package connstream

import (
	"go/ast"
	"go/types"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports unbounded stream reads from network connections.
var Analyzer = &analysis.Analyzer{
	Name:     "connstream",
	Doc:      "report json, gob and xml decoders and io.ReadAll reading straight from a net.Conn",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

const (
	decoderMessage = "a decoder on a raw connection buffers as much as the peer sends: read each message as a " +
		"length-prefixed frame capped at a maximum and decode the frame, or, for one message per connection, " +
		"read from io.LimitReader(conn, max)"
	readAllMessage = "io.ReadAll on a raw connection reads as much as the peer sends: read at most n+1 bytes " +
		"(io.LimitReader(conn, n+1)) and return an error when more than n arrive"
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
			case typeutil.IsFunc(fn, "io", "ReadAll"):
				message = readAllMessage
			case typeutil.IsFunc(fn, "encoding/json", "NewDecoder"), typeutil.IsFunc(fn, "encoding/json/jsontext", "NewDecoder"),
				typeutil.IsFunc(fn, "encoding/json/v2", "UnmarshalRead"), typeutil.IsFunc(fn, "encoding/gob", "NewDecoder"),
				typeutil.IsFunc(fn, "encoding/xml", "NewDecoder"):
				message = decoderMessage
			default:
				return true
			}

			if len(call.Args) > 0 && fromConn(pass.TypesInfo, call.Args[0], stack) {
				pass.Report(analysis.Diagnostic{Pos: call.Pos(), Message: message})
			}

			return true
		})
	})
}

// fromConn says whether e is a connection, bufio.NewReader of one, or a
// variable set to bufio.NewReader of one in the enclosing function.
func fromConn(info *types.Info, e ast.Expr, stack []ast.Node) bool {
	e = ast.Unparen(e)
	if isConn(info.TypeOf(e)) {
		return true
	}

	if call, ok := e.(*ast.CallExpr); ok {
		return isBufferedConn(info, call)
	}

	id, ok := e.(*ast.Ident)
	if !ok || info.Uses[id] == nil {
		return false
	}

	obj := info.Uses[id]

	for _, n := range stack {
		switch n := n.(type) {
		case *ast.FuncDecl:
			if n.Body != nil && setToBufferedConn(info, n.Body, obj) {
				return true
			}
		case *ast.FuncLit:
			if setToBufferedConn(info, n.Body, obj) {
				return true
			}
		}
	}

	return false
}

// setToBufferedConn says whether body sets obj to bufio.NewReader of a
// connection.
func setToBufferedConn(info *types.Info, body *ast.BlockStmt, obj types.Object) bool {
	found := false

	ast.Inspect(body, func(n ast.Node) bool {
		assign, ok := n.(*ast.AssignStmt)
		if !ok || len(assign.Lhs) != len(assign.Rhs) {
			return !found
		}

		for i, lhs := range assign.Lhs {
			lid, isIdent := lhs.(*ast.Ident)
			call, isCall := ast.Unparen(assign.Rhs[i]).(*ast.CallExpr)

			if isIdent && isCall && info.ObjectOf(lid) == obj && isBufferedConn(info, call) {
				found = true
			}
		}

		return !found
	})

	return found
}

func isBufferedConn(info *types.Info, call *ast.CallExpr) bool {
	fn := typeutil.CalleeFunc(info, call)

	return (typeutil.IsFunc(fn, "bufio", "NewReader") || typeutil.IsFunc(fn, "bufio", "NewReaderSize")) &&
		len(call.Args) > 0 && isConn(info.TypeOf(call.Args[0]))
}

// isConn says whether t has the methods that mark a net.Conn.
func isConn(t types.Type) bool {
	if t == nil {
		return false
	}

	methods := types.NewMethodSet(t)
	if _, isInterface := t.Underlying().(*types.Interface); !isInterface {
		methods = types.NewMethodSet(types.NewPointer(t))
		if _, isPointer := t.(*types.Pointer); isPointer {
			methods = types.NewMethodSet(t)
		}
	}

	for _, name := range []string{"Read", "LocalAddr", "RemoteAddr", "SetReadDeadline"} {
		if methods.Lookup(nil, name) == nil {
			return false
		}
	}

	return true
}
