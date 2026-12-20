// Package protojson reports a protobuf message encoded or decoded with
// encoding/json (v1 or v2) instead of google.golang.org/protobuf/encoding/protojson.
//
// encoding/json reads the struct tags protoc-gen-go writes, which hold the
// proto field names (timestamppb.Timestamp has json:"seconds,omitempty",
// protobuf v1.36.12 types/known/timestamppb/timestamp.pb.go:178), while the
// proto3 JSON mapping uses lowerCamelCase names (encoding/protojson/encode.go:63)
// and RFC 3339 text for a Timestamp. It also knows nothing of oneofs, enums
// as names or the other well-known types (https://protobuf.dev/programming-guides/json/).
// A message is a type with a ProtoReflect() protoreflect.Message method.
package protojson

import (
	"go/ast"
	"go/types"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/go/vet/internal/typeutil"
)

// Analyzer reports protobuf messages passed to encoding/json.
var Analyzer = &analysis.Analyzer{
	Name:     "protojson",
	Doc:      "report protobuf messages encoded or decoded with encoding/json instead of protojson",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

const (
	v1 = "encoding/json"
	v2 = "encoding/json/v2"
)

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		insp.WithStack([]ast.Node{(*ast.File)(nil), (*ast.CallExpr)(nil)}, func(n ast.Node, push bool, _ []ast.Node) bool {
			if !push {
				return false
			}

			if f, isFile := n.(*ast.File); isFile {
				return !typeutil.IsGenerated(f)
			}

			call, _ := n.(*ast.CallExpr)
			if arg := jsonValue(pass, call); arg != nil && isMessage(pass.TypesInfo.TypeOf(arg)) {
				pass.Reportf(arg.Pos(), "a protobuf message goes through google.golang.org/protobuf/encoding/protojson, not encoding/json: "+
					"encoding/json writes proto field names instead of lowerCamelCase, and breaks oneofs, enums and well-known types")
			}

			return true
		})
	})
}

// jsonValue returns the value an encoding/json call encodes or decodes into.
func jsonValue(pass *analysis.Pass, call *ast.CallExpr) ast.Expr {
	fn := typeutil.CalleeFunc(pass.TypesInfo, call)
	arg := func(i int) ast.Expr {
		if i < len(call.Args) {
			return call.Args[i]
		}

		return nil
	}

	switch {
	case typeutil.IsFunc(fn, v1, "Marshal"), typeutil.IsFunc(fn, v1, "MarshalIndent"), typeutil.IsFunc(fn, v2, "Marshal"),
		typeutil.IsMethod(fn, v1, "Encoder", "Encode"), typeutil.IsMethod(fn, v1, "Decoder", "Decode"):
		return arg(0)
	case typeutil.IsFunc(fn, v1, "Unmarshal"), typeutil.IsFunc(fn, v2, "Unmarshal"), typeutil.IsFunc(fn, v2, "UnmarshalRead"),
		typeutil.IsFunc(fn, v2, "UnmarshalDecode"), typeutil.IsFunc(fn, v2, "MarshalWrite"), typeutil.IsFunc(fn, v2, "MarshalEncode"):
		return arg(1)
	}

	return nil
}

// isMessage says whether t, or a pointer to it, has the method
// ProtoReflect() protoreflect.Message.
func isMessage(t types.Type) bool {
	if t == nil {
		return false
	}

	if ptr, ok := types.Unalias(t).(*types.Pointer); ok {
		t = ptr.Elem()
	}

	if _, isNamed := types.Unalias(t).(*types.Named); !isNamed {
		return false
	}

	sel := types.NewMethodSet(types.NewPointer(t)).Lookup(nil, "ProtoReflect")
	if sel == nil {
		return false
	}

	sig, ok := sel.Type().(*types.Signature)

	return ok && sig.Params().Len() == 0 && sig.Results().Len() == 1 &&
		typeutil.IsNamedType(sig.Results().At(0).Type(), "google.golang.org/protobuf/reflect/protoreflect", "Message")
}
