// Package jsonduration reports time.Duration and time.Time struct fields that
// encoding/json/v2 fails on, in packages where a file imports it.
//
// It has no default representation for time.Duration, so marshaling and
// unmarshaling one fail at run time (Go 1.27.5 src/encoding/json/v2/
// arshal_time.go:49-62 and 81-94). A format option in the tag is no way out: Go
// dropped it before the release (go.dev/issue/79071), and refuses the whole struct
// for it (fields.go:258-260, arshal_default.go:1138 and 1316). It does so before it
// asks a marshaler of the call, and also when a field around it hides this one. A
// time.Time has a representation, RFC 3339, so it is reported only with the option.
//
// encoding/json (v1) sets FormatDurationAsNano (DefaultV1Flags,
// internal/jsonflags/flags.go:51-64) and writes nanoseconds, so there a field
// without the option works. The gate is the package, not the file, because a
// struct is often declared in one file and marshaled in another.
//
// A field with no json tag, and a struct declared in a package without
// encoding/json/v2, are checked where a v2 Marshal or Unmarshal call reaches
// them, through fields, pointers, slices, arrays and map values. There every
// exported field counts, tagged or not, since v2 encodes untagged fields too.
// A type with its own JSON or text methods is checked only there, since v2 never
// reads its fields in a direction that has a method: one with MarshalJSON alone
// still fails in Unmarshal. An untagged field no v2 call reaches is left alone.
//
// A call whose options may say how to write a time.Duration, such as
// json.WithMarshalers, passes. In a package with such a call, a tagged field
// without a format option is reported only at the calls that pass none.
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

// Analyzer reports time.Duration and time.Time fields that encoding/json/v2 fails on.
var Analyzer = &analysis.Analyzer{
	Name:     "jsonduration",
	Doc:      "report time.Duration struct fields that encoding/json/v2 fails on at run time, and time.Time fields with a format: tag option",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

const v2 = "encoding/json/v2"

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		if !slices.ContainsFunc(pass.Files, func(f *ast.File) bool { return typeutil.ImportsPath(f, v2) }) {
			return
		}

		calls := v2Calls(pass, insp)
		hasOption := slices.ContainsFunc(calls, func(call v2Call) bool { return call.hasOption })
		reached := map[*types.Var]bool{}

		insp.WithStack([]ast.Node{(*ast.File)(nil), (*ast.StructType)(nil)}, func(n ast.Node, push bool, stack []ast.Node) bool {
			if !push {
				return false
			}

			if f, isFile := n.(*ast.File); isFile {
				return !typeutil.IsGenerated(f)
			}

			if st, isStruct := n.(*ast.StructType); isStruct && st.Fields != nil && !encodesItself(pass, st, stack) {
				checkFields(pass, st.Fields.List, hasOption, reached)
			}

			return true
		})

		for _, call := range calls {
			checkReached(pass, call, reached)
		}
	})
}

var (
	// With one of these, a type writes or reads itself (Go 1.27.5 src/encoding/json/v2/arshal_methods.go:34-36).
	marshalMethods   = []string{"MarshalJSON", "MarshalJSONTo", "MarshalText", "AppendText"}
	unmarshalMethods = []string{"UnmarshalJSON", "UnmarshalJSONFrom", "UnmarshalText"}

	// Each of these may say how to write or read a time.Duration.
	marshalOptions   = []string{"WithMarshalers", "FormatDurationAsNano", "DefaultOptionsV1"}
	unmarshalOptions = []string{"WithUnmarshalers", "FormatDurationAsNano", "DefaultOptionsV1"}
)

// v2Call is a call that marshals or fills value.
type v2Call struct {
	*ast.CallExpr

	value     types.Type
	methods   []string // with which a type does the call's work itself
	hasOption bool     // may say how to write or read a time.Duration
}

func v2Calls(pass *analysis.Pass, insp *inspector.Inspector) []v2Call {
	var calls []v2Call

	given := valuesGiven(pass.TypesInfo, insp)

	insp.Nodes([]ast.Node{(*ast.File)(nil), (*ast.CallExpr)(nil)}, func(n ast.Node, push bool) bool {
		if f, isFile := n.(*ast.File); isFile {
			return !typeutil.IsGenerated(f)
		}

		call, _ := n.(*ast.CallExpr)
		fn := typeutil.CalleeFunc(pass.TypesInfo, call)

		if !push || fn == nil || !typeutil.IsFunc(fn, v2, fn.Name()) {
			return true
		}

		value, methods, names := 1, marshalMethods, marshalOptions

		switch fn.Name() {
		case "Marshal":
			value = 0
		case "MarshalWrite", "MarshalEncode":
		case "Unmarshal", "UnmarshalRead", "UnmarshalDecode":
			methods, names = unmarshalMethods, unmarshalOptions
		default:
			return true
		}

		if len(call.Args) <= value {
			return true // json.Unmarshal(pair()): one call fills every argument
		}

		opts := options{info: pass.TypesInfo, given: given, names: names, seen: map[types.Object]bool{}, unseen: true}
		hasOption := opts.haveOne(call.Args[value+1:])

		if fn.Name() == "MarshalEncode" || fn.Name() == "UnmarshalDecode" {
			opts.unseen = opts.areNamed()
			hasOption = hasOption || opts.haveOne(call.Args[:1])
		}

		calls = append(calls, v2Call{call, pass.TypesInfo.TypeOf(call.Args[value]), methods, hasOption})

		return true
	})

	return calls
}

// valuesGiven returns what the package gives to each of its variables, and to the
// elements of a list: opts[0] = json.Deterministic(true).
func valuesGiven(info *types.Info, insp *inspector.Inspector) map[types.Object][]ast.Expr {
	given := map[types.Object][]ast.Expr{}
	give := func(to ast.Expr, values ...ast.Expr) {
		if element, ok := to.(*ast.IndexExpr); ok {
			to = ast.Unparen(element.X)
		}

		if id, ok := to.(*ast.Ident); ok {
			given[info.ObjectOf(id)] = append(given[info.ObjectOf(id)], values...)
		}
	}

	for n := range insp.PreorderSeq((*ast.AssignStmt)(nil), (*ast.ValueSpec)(nil)) {
		switch n := n.(type) {
		case *ast.AssignStmt:
			for i, to := range n.Lhs {
				give(to, n.Rhs[min(i, len(n.Rhs)-1)])
			}
		case *ast.ValueSpec:
			for i, to := range n.Names {
				give(to, n.Values[min(i, len(n.Values)):min(i+1, len(n.Values))]...)
			}
		}
	}

	return given
}

// options looks in the options of a call for one of names.
type options struct {
	info   *types.Info
	given  map[types.Object][]ast.Expr
	names  []string
	seen   map[types.Object]bool
	unseen bool // the answer for options from out of sight, such as a parameter
}

// haveOne says whether one of args, an option or a list, may be one of names. An
// encoder or a decoder counts for the options that it was made with.
func (o options) haveOne(args []ast.Expr) bool {
	return slices.ContainsFunc(args, func(arg ast.Expr) bool {
		switch arg := ast.Unparen(arg).(type) {
		case *ast.CompositeLit:
			return o.haveOne(arg.Elts)
		case *ast.CallExpr:
			switch fn := o.info.Uses[typeutil.UsedIdent(arg.Fun)].(type) {
			case *types.Builtin: // append, or make
				return fn.Name() == "append" && o.haveOne(arg.Args)
			case *types.Func:
				switch name := fn.Name(); {
				case !isOfJSON(fn):
				case name == "JoinOptions":
					return o.haveOne(arg.Args)
				case name == "NewEncoder" || name == "NewDecoder":
					return o.haveOne(arg.Args[1:])
				default:
					return slices.Contains(o.names, name)
				}
			}
		case *ast.Ident:
			v, _ := o.info.Uses[arg].(*types.Var)
			if values, isGiven := o.given[v]; isGiven && v.Kind() != types.ParamVar {
				if o.seen[v] {
					return false
				}

				o.seen[v] = true

				return o.haveOne(values)
			}
		}

		return o.unseen
	})
}

// areNamed says whether the package names one of the options anywhere, as it does
// when it makes the encoder that a function gets as a parameter.
func (o options) areNamed() bool {
	for _, obj := range o.info.Uses {
		if fn, ok := obj.(*types.Func); ok && isOfJSON(fn) && slices.Contains(o.names, fn.Name()) {
			return true
		}
	}

	return false
}

func isOfJSON(fn *types.Func) bool {
	return fn.Pkg() != nil && slices.Contains([]string{"encoding/json", v2, "encoding/json/jsontext"}, fn.Pkg().Path())
}

// checkReached reports, at an encoding/json/v2 call, each field that the call
// reaches and v2 fails on, unless seen holds it: the struct check, or an
// earlier call, already reported it. A type with one of the call's methods does its
// work itself.
func checkReached(pass *analysis.Pass, call v2Call, seen map[*types.Var]bool) {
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
			if !isRead(st, i, hidden) {
				continue
			}

			if inner, isNamed := embedded(field, st.Tag(i)); isNamed && !hasMethod(inner, call.methods) {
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
			if st, isStruct := u.Underlying().(*types.Struct); isStruct && !hasMethod(u, call.methods) {
				walkFields(u.Obj().Name(), st, nil)
			}
		}
	}

	walk(call.value)
}

// isRead says whether v2 looks at the i-th field of st. One that a field around it
// hides counts for a format option alone, which v2 refuses anywhere in the struct.
func isRead(st *types.Struct, i int, hidden []string) bool {
	field, tag := st.Field(i), st.Tag(i)
	if !field.Exported() && !field.Embedded() || reflect.StructTag(tag).Get("json") == "-" {
		return false
	}

	return !slices.Contains(hidden, jsonName(st, i)) || hasFormat(tag)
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

// reportField reports field of struct owner once, when v2 fails on it.
func reportField(pass *analysis.Pass, call v2Call, owner string, field *types.Var, tag string, seen map[*types.Var]bool) {
	if why := whyFails(field.Type(), hasFormat(tag), call.hasOption); why != "" && !seen[field] && !field.Embedded() {
		seen[field] = true
		pass.Reportf(call.Pos(), why, owner+"."+field.Name())
	}
}

const (
	refused = "Go 1.27 refuses a struct with a format: tag option, so %s fails at run time. Remove the option"
	instead = ". Use a named type with MarshalText and UnmarshalText, a number that names its unit (TimeoutMS int64), " +
		"or json.WithMarshalers and json.WithUnmarshalers"
)

// whyFails says why v2 fails on a field of type t and what works instead, or "": on a
// time.Duration that no option of the call covers, and on any time with a format option.
func whyFails(t types.Type, isFormatted, hasOption bool) string {
	isDuration := typeutil.IsNamedOrPtr(t, "time", "Duration")

	switch {
	case isDuration && isFormatted:
		return refused + instead
	case isDuration && !hasOption:
		return "encoding/json/v2 has no default representation for a time.Duration, and Go 1.27 refuses a format: tag option too, " +
			"so %s fails at run time" + instead
	case isFormatted && typeutil.IsNamedOrPtr(t, "time", "Time"):
		return refused + ", and a time.Time is written as RFC 3339. For another form, use a named type with MarshalText and UnmarshalText, " +
			"or json.WithMarshalers and json.WithUnmarshalers"
	}

	return ""
}

// hasFormat says whether the json tag in tag has a format option.
func hasFormat(tag string) bool {
	opts := strings.Split(reflect.StructTag(tag).Get("json"), ",")[1:]

	return typeutil.HasTagOption(opts, "format")
}

// hasMethod says whether t, or a pointer to it, has one of methods.
func hasMethod(t *types.Named, methods []string) bool {
	set := types.NewMethodSet(types.NewPointer(t))

	return slices.ContainsFunc(methods, func(name string) bool { return set.Lookup(nil, name) != nil })
}

// encodesItself says whether st is the body of a type declared with a JSON method of its own.
func encodesItself(pass *analysis.Pass, st *ast.StructType, stack []ast.Node) bool {
	spec, ok := stack[len(stack)-2].(*ast.TypeSpec)
	if !ok {
		return false
	}

	named, ok := types.Unalias(pass.TypesInfo.Defs[spec.Name].Type()).(*types.Named)

	return ok && spec.Type == st && (hasMethod(named, marshalMethods) || hasMethod(named, unmarshalMethods))
}

// checkFields reports each json-tagged field that v2 fails on, and adds it to
// seen. When a call of the package has an option for a time.Duration, a field
// without a format option may work, so the calls decide.
func checkFields(pass *analysis.Pass, fields []*ast.Field, hasOption bool, seen map[*types.Var]bool) {
	for _, field := range fields {
		_, opts, hasJSON := typeutil.JSONTag(field)
		why := whyFails(pass.TypesInfo.TypeOf(field.Type), typeutil.HasTagOption(opts, "format"), hasOption)

		if !hasJSON || why == "" {
			continue
		}

		for _, name := range field.Names {
			if v, ok := pass.TypesInfo.Defs[name].(*types.Var); ok && v.Exported() {
				seen[v] = true
				pass.Reportf(field.Tag.Pos(), why, name.Name)
			}
		}
	}
}
