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
// exported field counts, tagged or not, since v2 encodes untagged fields too.
// A type with its own JSON methods is checked only there, since v2 never reads
// its fields in a direction that has a method: one with MarshalJSON alone still
// fails in Unmarshal. An untagged field no v2 call reaches is left alone.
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

		reached := map[*types.Var]bool{}

		insp.WithStack([]ast.Node{(*ast.File)(nil), (*ast.StructType)(nil)}, func(n ast.Node, push bool, stack []ast.Node) bool {
			if !push {
				return false
			}

			if f, isFile := n.(*ast.File); isFile {
				return !typeutil.IsGenerated(f)
			}

			if st, isStruct := n.(*ast.StructType); isStruct && st.Fields != nil && !encodesItself(pass, st, stack) {
				checkFields(pass, st.Fields.List, reached)
			}

			return true
		})

		insp.Nodes([]ast.Node{(*ast.File)(nil), (*ast.CallExpr)(nil)}, func(n ast.Node, _ bool) bool {
			if f, isFile := n.(*ast.File); isFile {
				return !typeutil.IsGenerated(f)
			}

			call, _ := n.(*ast.CallExpr)
			if arg, methods := v2Value(pass, call); arg != nil {
				checkReached(pass, call, pass.TypesInfo.TypeOf(arg), methods, reached)
			}

			return true
		})
	})
}

var (
	marshalMethods   = []string{"MarshalJSON", "MarshalJSONTo"}
	unmarshalMethods = []string{"UnmarshalJSON", "UnmarshalJSONFrom"}
)

// v2Value returns the value an encoding/json/v2 call marshals or fills, and the
// methods with which a type does that itself.
func v2Value(pass *analysis.Pass, call *ast.CallExpr) (ast.Expr, []string) {
	fn := typeutil.CalleeFunc(pass.TypesInfo, call)

	switch {
	case typeutil.IsFunc(fn, v2, "Marshal") && len(call.Args) > 0:
		return call.Args[0], marshalMethods
	case (typeutil.IsFunc(fn, v2, "MarshalWrite") || typeutil.IsFunc(fn, v2, "MarshalEncode")) && len(call.Args) > 1:
		return call.Args[1], marshalMethods
	case (typeutil.IsFunc(fn, v2, "Unmarshal") || typeutil.IsFunc(fn, v2, "UnmarshalRead") ||
		typeutil.IsFunc(fn, v2, "UnmarshalDecode")) && len(call.Args) > 1:
		return call.Args[1], unmarshalMethods
	}

	return nil, nil
}

// checkReached reports, at an encoding/json/v2 call, each time.Duration field
// without a format option that the call reaches, unless seen holds it: the
// struct check above, or an earlier call, already reported it. A type with one
// of methods does the call's work itself.
func checkReached(pass *analysis.Pass, call *ast.CallExpr, t types.Type, methods []string, seen map[*types.Var]bool) {
	var walk func(types.Type)

	// walkFields walks the fields of st, but none that a struct around it
	// replaces: an outer field hides an embedded one with the same name.
	var walkFields func(owner string, st *types.Struct, hidden []string)

	visited := map[types.Type]bool{}
	walkFields = func(owner string, st *types.Struct, hidden []string) {
		names := slices.Clone(hidden)
		for i := range st.NumFields() {
			names = append(names, jsonName(st, i))
		}

		for i := range st.NumFields() {
			field := st.Field(i)
			if !field.Exported() && !field.Embedded() || reflect.StructTag(st.Tag(i)).Get("json") == "-" {
				continue // v2 never reads it
			}

			if slices.Contains(hidden, jsonName(st, i)) {
				continue
			}

			if inner, isNamed := embedded(field, st.Tag(i)); isNamed && !hasMethod(inner, methods) {
				if innerStruct, isStruct := inner.Underlying().(*types.Struct); isStruct && !visited[inner] {
					visited[inner] = true
					walkFields(inner.Obj().Name(), innerStruct, names)
				}

				continue
			}

			walk(field.Type())
			reportField(pass, call, owner, field, st.Tag(i), seen)
		}
	}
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
		case *types.Struct:
			walkFields("struct", u, nil)
		case *types.Named:
			if st, isStruct := u.Underlying().(*types.Struct); isStruct && !hasMethod(u, methods) {
				walkFields(u.Obj().Name(), st, nil)
			}
		}
	}

	walk(t)
}

// jsonName returns the name of the i-th field of st in JSON.
func jsonName(st *types.Struct, i int) string {
	if name, _, _ := strings.Cut(reflect.StructTag(st.Tag(i)).Get("json"), ","); name != "" {
		return name
	}

	return st.Field(i).Name()
}

// embedded returns the type of a field whose own fields v2 writes in place: an
// embedded one with no name in its tag.
func embedded(field *types.Var, tag string) (*types.Named, bool) {
	if name, _, _ := strings.Cut(reflect.StructTag(tag).Get("json"), ","); !field.Embedded() || name != "" {
		return nil, false
	}

	t := types.Unalias(field.Type())
	if ptr, isPtr := t.(*types.Pointer); isPtr {
		t = types.Unalias(ptr.Elem())
	}

	named, ok := t.(*types.Named)

	return named, ok
}

// reportField reports field of struct owner once, when it is a time.Duration
// with no format option.
func reportField(pass *analysis.Pass, call *ast.CallExpr, owner string, field *types.Var, tag string, seen map[*types.Var]bool) {
	if seen[field] || !durationWithoutFormat(field, tag) {
		return
	}

	seen[field] = true
	pass.Reportf(call.Pos(), "encoding/json/v2 fails at run time on %s.%s: a time.Duration with no format option; "+
		"add one to the field's json tag (e.g. json:\"...,format:nano\" or format:iso8601)", owner, field.Name())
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

// hasMethod says whether t, or a pointer to it, has one of methods.
func hasMethod(t *types.Named, methods []string) bool {
	set := types.NewMethodSet(types.NewPointer(t))

	return slices.ContainsFunc(methods, func(name string) bool { return set.Lookup(nil, name) != nil })
}

// encodesItself says whether st is the body of a type declared with a JSON method of its own.
func encodesItself(pass *analysis.Pass, st *ast.StructType, stack []ast.Node) bool {
	if len(stack) < 2 {
		return false
	}

	spec, ok := stack[len(stack)-2].(*ast.TypeSpec)
	if !ok {
		return false
	}

	obj := pass.TypesInfo.Defs[spec.Name]
	if obj == nil {
		return false
	}

	named, ok := types.Unalias(obj.Type()).(*types.Named)

	return ok && spec.Type == st && (hasMethod(named, marshalMethods) || hasMethod(named, unmarshalMethods))
}

// checkFields reports each json-tagged time.Duration field with no format
// option, and adds it to seen.
func checkFields(pass *analysis.Pass, fields []*ast.Field, seen map[*types.Var]bool) {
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

			for _, name := range field.Names {
				if v, ok := pass.TypesInfo.Defs[name].(*types.Var); ok {
					seen[v] = true
				}
			}
		}
	}
}
