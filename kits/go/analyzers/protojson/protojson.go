// Package protojson reports a protobuf message encoded or decoded with
// encoding/json (v1 or v2) instead of google.golang.org/protobuf/encoding/protojson.
//
// encoding/json reads the struct tags protoc-gen-go writes, which hold the
// proto field names (timestamppb.Timestamp has json:"seconds,omitempty",
// protobuf v1.36.12 types/known/timestamppb/timestamp.pb.go:178), while the
// proto3 JSON mapping uses lowerCamelCase names (encoding/protojson/encode.go:63)
// and RFC 3339 text for a Timestamp. It also knows nothing of oneofs, enums
// as names or the other well-known types (https://protobuf.dev/programming-guides/json/).
// A message is a type with a ProtoReflect() protoreflect.Message method. One
// with its own MarshalJSON or UnmarshalJSON (json/v2: MarshalJSONTo,
// UnmarshalJSONFrom) for the call is skipped: that method decides the JSON.
package protojson

import (
	"go/ast"
	"go/types"
	"slices"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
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
			arg, methods := jsonValue(pass, call)
			if t := pass.TypesInfo.TypeOf(arg); arg != nil && isMessage(t) && !hasMethod(t, methods) {
				pass.Reportf(arg.Pos(), "a protobuf message goes through google.golang.org/protobuf/encoding/protojson, not encoding/json: "+
					"encoding/json writes proto field names instead of lowerCamelCase, and breaks oneofs, enums and well-known types")
			}

			return true
		})
	})
}

// jsonValue returns the value an encoding/json call encodes or decodes into,
// and the methods that call would hand that value to instead.
func jsonValue(pass *analysis.Pass, call *ast.CallExpr) (ast.Expr, []string) {
	fn := typeutil.CalleeFunc(pass.TypesInfo, call)
	arg := func(i int) ast.Expr {
		if i < len(call.Args) {
			return call.Args[i]
		}

		return nil
	}

	var (
		v1Marshal   = []string{"MarshalJSON"}
		v1Unmarshal = []string{"UnmarshalJSON"}
		v2Marshal   = []string{"MarshalJSON", "MarshalJSONTo"}
		v2Unmarshal = []string{"UnmarshalJSON", "UnmarshalJSONFrom"}
	)

	switch {
	case typeutil.IsFunc(fn, v1, "Marshal"), typeutil.IsFunc(fn, v1, "MarshalIndent"), typeutil.IsMethod(fn, v1, "Encoder", "Encode"):
		return arg(0), v1Marshal
	case typeutil.IsMethod(fn, v1, "Decoder", "Decode"):
		return arg(0), v1Unmarshal
	case typeutil.IsFunc(fn, v1, "Unmarshal"):
		return arg(1), v1Unmarshal
	case typeutil.IsFunc(fn, v2, "Marshal"):
		return arg(0), v2Marshal
	case typeutil.IsFunc(fn, v2, "MarshalWrite"), typeutil.IsFunc(fn, v2, "MarshalEncode"):
		return arg(1), v2Marshal
	case typeutil.IsFunc(fn, v2, "Unmarshal"), typeutil.IsFunc(fn, v2, "UnmarshalRead"), typeutil.IsFunc(fn, v2, "UnmarshalDecode"):
		return arg(1), v2Unmarshal
	}

	return nil, nil
}

// hasMethod says whether t has one of methods, which then encodes or decodes
// it in place of the struct fields (often with protojson itself).
func hasMethod(t types.Type, methods []string) bool {
	mset := types.NewMethodSet(t)

	return slices.ContainsFunc(methods, func(name string) bool { return mset.Lookup(nil, name) != nil })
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
