// Package jsonduration reports time.Duration struct fields with a json tag
// that lacks an explicit format option (e.g. format:nano or format:iso8601),
// in packages where a file imports encoding/json/v2.
//
// encoding/json/v2 has no default representation for time.Duration: without
// a format option, marshaling and unmarshaling fail at run time (Go 1.27.5
// src/encoding/json/v2/arshal_time.go:49-62 and 81-94). encoding/json (v1)
// sets FormatDurationAsNano (DefaultV1Flags, internal/jsonflags/flags.go:51-64)
// and writes nanoseconds, so there the field works and the message would be
// false. The gate is the package, not the file, because a struct is often
// declared in one file and marshaled in another.
//
// A field with no json tag, and a struct declared in a package without
// encoding/json/v2, are checked where a v2 Marshal or Unmarshal call reaches
// them, through fields, pointers, slices, arrays and map values. There every
// exported field counts, tagged or not, since v2 encodes untagged fields too;
// a type with its own JSON methods is skipped, since v2 never reads its
// fields. An untagged field no v2 call reaches is left alone.
package jsonduration

import (
	"go/ast"
	"go/types"
	"reflect"
	"slices"
	"strings"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports JSON-tagged time.Duration fields missing a format option.
var Analyzer = &analysis.Analyzer{
	Name:     "jsonduration",
	Doc:      "report time.Duration struct fields missing a json format: option where encoding/json/v2 reaches them",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

const v2 = "encoding/json/v2"

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		if !slices.ContainsFunc(pass.Files, func(f *ast.File) bool { return typeutil.ImportsPath(f, v2) }) {
			return
		}

		insp.WithStack([]ast.Node{(*ast.File)(nil), (*ast.StructType)(nil)}, func(n ast.Node, push bool, _ []ast.Node) bool {
			if !push {
				return false
			}

			if f, isFile := n.(*ast.File); isFile {
				return !typeutil.IsGenerated(f)
			}

			if st, isStruct := n.(*ast.StructType); isStruct && st.Fields != nil {
				checkFields(pass, st.Fields.List)
			}

			return true
		})

		reached := map[*types.Var]bool{}

		insp.Preorder([]ast.Node{(*ast.CallExpr)(nil)}, func(n ast.Node) {
			call, _ := n.(*ast.CallExpr)
			if arg := v2Value(pass, call); arg != nil {
				checkReached(pass, call, pass.TypesInfo.TypeOf(arg), reached)
			}
		})
	})
}

// v2Value returns the value an encoding/json/v2 call marshals or fills.
func v2Value(pass *analysis.Pass, call *ast.CallExpr) ast.Expr {
	fn := typeutil.CalleeFunc(pass.TypesInfo, call)

	switch {
	case typeutil.IsFunc(fn, v2, "Marshal") && len(call.Args) > 0:
		return call.Args[0]
	case (typeutil.IsFunc(fn, v2, "MarshalWrite") || typeutil.IsFunc(fn, v2, "MarshalEncode") ||
		typeutil.IsFunc(fn, v2, "Unmarshal") || typeutil.IsFunc(fn, v2, "UnmarshalRead") ||
		typeutil.IsFunc(fn, v2, "UnmarshalDecode")) && len(call.Args) > 1:
		return call.Args[1]
	}

	return nil
}

// checkReached reports, at an encoding/json/v2 call, each time.Duration field
// without a format option that the call reaches, unless the struct check
// above already reported it: a json-tagged field of this package's own
// structs.
func checkReached(pass *analysis.Pass, call *ast.CallExpr, t types.Type, seen map[*types.Var]bool) {
	var walk func(types.Type)

	visited := map[types.Type]bool{}
	walk = func(t types.Type) {
		if t == nil || visited[t] {
			return
		}

		visited[t] = true

		switch u := types.Unalias(t).(type) {
		case *types.Pointer:
			walk(u.Elem())
		case *types.Slice:
			walk(u.Elem())
		case *types.Array:
			walk(u.Elem())
		case *types.Map:
			walk(u.Elem())
		case *types.Named:
			st, isStruct := u.Underlying().(*types.Struct)
			if !isStruct || customJSON(u) {
				return
			}

			for i := range st.NumFields() {
				field := st.Field(i)
				if !field.Exported() && !field.Embedded() || reflect.StructTag(st.Tag(i)).Get("json") == "-" {
					continue // v2 never reads it
				}

				walk(field.Type())
				reportField(pass, call, u, field, st.Tag(i), seen)
			}
		}
	}

	walk(t)
}

// reportField reports field of struct owner once, when it is a time.Duration
// with no format option that the struct check has not reported.
func reportField(pass *analysis.Pass, call *ast.CallExpr, owner *types.Named, field *types.Var, tag string, seen map[*types.Var]bool) {
	_, tagged := reflect.StructTag(tag).Lookup("json")
	if owner.Obj().Pkg() == pass.Pkg && tagged || seen[field] || !durationWithoutFormat(field, tag) {
		return
	}

	seen[field] = true
	pass.Reportf(call.Pos(), "encoding/json/v2 fails at run time on %s.%s: a time.Duration with no format option; "+
		"add one to the field's json tag (e.g. json:\"...,format:nano\" or format:iso8601)", owner.Obj().Name(), field.Name())
}

// durationWithoutFormat says whether v2 marshals field, a time.Duration, with
// no format option: its tag, if any, has no format.
func durationWithoutFormat(field *types.Var, tag string) bool {
	if field.Embedded() || !typeutil.IsNamedOrPtr(field.Type(), "time", "Duration") {
		return false
	}

	val, ok := reflect.StructTag(tag).Lookup("json")
	opts := strings.Split(val, ",")[1:]

	return !ok || !typeutil.HasTagOption(opts, "format")
}

// customJSON says whether t encodes itself, so v2 never reads its fields.
func customJSON(t *types.Named) bool {
	methods := types.NewMethodSet(types.NewPointer(t))

	return slices.ContainsFunc([]string{"MarshalJSON", "MarshalJSONTo", "UnmarshalJSON", "UnmarshalJSONFrom"}, func(name string) bool {
		return methods.Lookup(nil, name) != nil
	})
}

func checkFields(pass *analysis.Pass, fields []*ast.Field) {
	for _, field := range fields {
		if !typeutil.IsExportedField(field) {
			continue
		}

		if !typeutil.IsNamedOrPtr(pass.TypesInfo.TypeOf(field.Type), "time", "Duration") {
			continue
		}

		_, opts, hasJSON := typeutil.JSONTag(field)
		if hasJSON && !typeutil.HasTagOption(opts, "format") {
			pass.Reportf(field.Tag.Pos(), `time.Duration JSON field lacks explicit format option (e.g. json:"...,format:nano" or format:iso8601); encoding/json/v2 fails at run time without one`)
		}
	}
}
