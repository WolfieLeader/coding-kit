// Package jsonv2omitempty reports json:"...,omitempty" on bool, numeric, or
// time.Time fields in packages where a file imports encoding/json/v2.
//
// In encoding/json/v2, omitempty omits empty JSON values ("", [], {}, null),
// not Go zero values (0, false, zero time.Time); use omitzero instead. The
// gate is the package, not the file, because a struct is often declared in
// one file and marshaled in another; a file that imports encoding/json (v1)
// and not v2 is left alone, since its structs are v1's. So is a struct that
// only its own package can fill in or encode, and never does: it is decoded, and
// a tag for encoding changes nothing. An exported struct counts as such in
// package main, and under internal/ when its name says that the program takes it
// in: ResetRequest. So does one with a toml or yaml tag that its package never
// encodes: it comes from a file of settings. What a test does
// with the program's struct doesn't count.
package jsonv2omitempty

import (
	"go/ast"
	"go/token"
	"go/types"
	"reflect"
	"regexp"
	"slices"
	"strings"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports omitempty on zero-valued bool, numeric, and time.Time fields
// in packages that import encoding/json/v2.
var Analyzer = &analysis.Analyzer{
	Name:     "jsonv2omitempty",
	Doc:      "report json omitempty on bool, numeric, or time.Time fields in encoding/json/v2 packages",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

const v2 = "encoding/json/v2"

// takenIn names what the program gets from outside, as SearchInput.
var takenIn = regexp.MustCompile(`(?:Args|Body|Filters?|Input|Params|Query|Request)$`)

var settingsTag = regexp.MustCompile(`\b(?:toml|yaml):"`)

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		if !slices.ContainsFunc(pass.Files, func(f *ast.File) bool { return typeutil.ImportsPath(f, v2) }) {
			return
		}

		filled, encoded := filledStructs(pass, insp)

		insp.WithStack([]ast.Node{(*ast.File)(nil), (*ast.TypeSpec)(nil), (*ast.StructType)(nil)}, func(n ast.Node, push bool, _ []ast.Node) bool {
			if !push {
				return false
			}

			if f, isFile := n.(*ast.File); isFile {
				v1Only := typeutil.ImportsPath(f, "encoding/json") && !typeutil.ImportsPath(f, v2)

				return !typeutil.IsGenerated(f) && !v1Only
			}

			if spec, isType := n.(*ast.TypeSpec); isType {
				st, isStruct := spec.Type.(*ast.StructType)
				if !isStruct {
					return true
				}

				private := !spec.Name.IsExported() || pass.Pkg.Name() == "main" ||
					takenIn.MatchString(spec.Name.Name) && slices.Contains(strings.Split(pass.Pkg.Path(), "/"), "internal")
				is := pass.TypesInfo.TypeOf(spec.Name).Underlying()

				return (!private || filled[is]) && (!isSettings(st) || encoded[is])
			}

			if st, isStruct := n.(*ast.StructType); isStruct && st.Fields != nil {
				checkFields(pass, st.Fields.List)
			}

			return true
		})
	})
}

// isSettings reports a struct that a file of settings fills in: Limit int `json:"limit,omitempty" toml:"limit"`.
func isSettings(st *ast.StructType) bool {
	return slices.ContainsFunc(st.Fields.List, func(field *ast.Field) bool {
		return field.Tag != nil && settingsTag.MatchString(field.Tag.Value)
	})
}

// filledStructs finds the types of the package's structs that its code fills
// in, with a literal (T{A: 1}) or a field at a time (t.A = 1), or encodes as they
// are, alone or inside another value (json.Marshal(list)). A test that does so
// with a struct of the program says nothing about the program. What stands
// behind a type is the key, and type plain event shares it with event. The second
// result has only those that it encodes.
func filledStructs(pass *analysis.Pass, insp *inspector.Inspector) (filled, encoded map[types.Type]bool) {
	f := filler{pass, map[types.Type]bool{}, map[types.Type]bool{}, map[encoding]bool{}}

	insp.Preorder([]ast.Node{(*ast.CompositeLit)(nil), (*ast.AssignStmt)(nil), (*ast.CallExpr)(nil)}, func(n ast.Node) {
		switch n := n.(type) {
		case *ast.CompositeLit:
			if len(n.Elts) > 0 {
				f.fill(n)
			}
		case *ast.CallExpr:
			if fn := typeutil.CalleeFunc(pass.TypesInfo, n); fn != nil && strings.HasPrefix(fn.Name(), "Marshal") {
				for _, arg := range n.Args {
					f.encode(pass.TypesInfo.TypeOf(arg), arg.Pos())
				}
			}
		case *ast.AssignStmt:
			for _, l := range n.Lhs {
				if sel, ok := ast.Unparen(l).(*ast.SelectorExpr); ok {
					f.fill(sel.X)
				}
			}
		}
	})

	return f.filled, f.encoded
}

type filler struct {
	pass    *analysis.Pass
	filled  map[types.Type]bool
	encoded map[types.Type]bool
	seen    map[encoding]bool // a type can hold itself
}

type encoding struct {
	obj    types.Object
	inTest bool
}

// add marks t, which the code at pos uses, in one of the two maps.
func (f filler) add(to map[types.Type]bool, t types.Type, pos token.Pos) {
	named, ok := types.Unalias(t).(*types.Named)
	if ok && (!typeutil.IsTestPos(f.pass, pos) || typeutil.IsTestPos(f.pass, named.Obj().Pos())) {
		to[named.Origin().Underlying()] = true
	}
}

// fill marks the type of e, or the one it points to.
func (f filler) fill(e ast.Expr) {
	t := f.pass.TypesInfo.TypeOf(e)
	if p, ok := types.Unalias(t).(*types.Pointer); ok {
		t = p.Elem()
	}

	f.add(f.filled, t, e.Pos())
}

// encode marks t and what encoding it reaches: the items of a list or a map,
// and the fields of a struct. A type that encodes itself decides what it writes.
func (f filler) encode(t types.Type, pos token.Pos) {
	if writesItself(t) {
		return
	}

	f.add(f.filled, t, pos)
	f.add(f.encoded, t, pos)

	if named, ok := types.Unalias(t).(*types.Named); ok {
		key := encoding{named.Obj(), typeutil.IsTestPos(f.pass, pos)}
		if f.seen[key] {
			return
		}

		f.seen[key] = true
	}

	switch t := t.Underlying().(type) {
	case *types.Struct:
		for i, field := range slices.Collect(t.Fields()) {
			if (field.Exported() || field.Embedded()) && reflect.StructTag(t.Tag(i)).Get("json") != "-" {
				f.encode(field.Type(), pos)
			}
		}
	case interface{ Elem() types.Type }: // a pointer, a list, an array or a map
		f.encode(t.Elem(), pos)
	}
}

// writesItself reports a type with a method that encoding/json/v2 calls to encode it.
func writesItself(t types.Type) bool {
	return slices.ContainsFunc([]string{"MarshalJSONTo", "MarshalJSON", "MarshalText", "AppendText"}, func(name string) bool {
		own, _, _ := types.LookupFieldOrMethod(t, true, nil, name)

		return own != nil
	})
}

func checkFields(pass *analysis.Pass, fields []*ast.Field) {
	for _, field := range fields {
		if !typeutil.IsExportedField(field) {
			continue
		}

		_, opts, hasJSON := typeutil.JSONTag(field)
		if !hasJSON || !typeutil.HasTagOption(opts, "omitempty") || typeutil.HasTagOption(opts, "omitzero") {
			continue
		}

		if kind := needsOmitZero(pass.TypesInfo.TypeOf(field.Type)); kind != "" {
			pass.Reportf(field.Tag.Pos(), "in encoding/json/v2, omitempty does not omit zero %s values; use omitzero", kind)
		}
	}
}

func needsOmitZero(t types.Type) string {
	if typeutil.IsNamedType(t, "time", "Time") {
		return "time.Time"
	}

	basic, ok := t.Underlying().(*types.Basic)
	if !ok || writesItself(t) {
		return ""
	}

	info := basic.Info()
	switch {
	case info&types.IsBoolean != 0:
		return "bool"
	case info&(types.IsInteger|types.IsFloat) != 0:
		return "numeric"
	default:
		return ""
	}
}
