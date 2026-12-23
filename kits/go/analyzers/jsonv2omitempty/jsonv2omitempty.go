// Package jsonv2omitempty reports json:"...,omitempty" on bool, numeric, or
// time.Time fields in packages where a file imports encoding/json/v2.
//
// In encoding/json/v2, omitempty omits empty JSON values ("", [], {}, null),
// not Go zero values (0, false, zero time.Time); use omitzero instead. The
// gate is the package, not the file, because a struct is often declared in
// one file and marshaled in another; a file that imports encoding/json (v1)
// and not v2 is left alone, since its structs are v1's. So is a struct that
// only its own package can fill in or encode, and never does: it is decoded, and
// a tag for encoding changes nothing. What a test does with the program's struct
// doesn't count.
package jsonv2omitempty

import (
	"go/ast"
	"go/token"
	"go/types"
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

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		if !slices.ContainsFunc(pass.Files, func(f *ast.File) bool { return typeutil.ImportsPath(f, v2) }) {
			return
		}

		filled := filledStructs(pass, insp)

		insp.WithStack([]ast.Node{(*ast.File)(nil), (*ast.TypeSpec)(nil), (*ast.StructType)(nil)}, func(n ast.Node, push bool, _ []ast.Node) bool {
			if !push {
				return false
			}

			if f, isFile := n.(*ast.File); isFile {
				v1Only := typeutil.ImportsPath(f, "encoding/json") && !typeutil.ImportsPath(f, v2)

				return !typeutil.IsGenerated(f) && !v1Only
			}

			if spec, isType := n.(*ast.TypeSpec); isType {
				_, isStruct := spec.Type.(*ast.StructType)
				private := !spec.Name.IsExported() || pass.Pkg.Name() == "main"

				return !isStruct || !private || filled[pass.TypesInfo.Defs[spec.Name]]
			}

			if st, isStruct := n.(*ast.StructType); isStruct && st.Fields != nil {
				checkFields(pass, st.Fields.List)
			}

			return true
		})
	})
}

// filledStructs finds the types of the package's structs that its code fills
// in, with a literal (T{A: 1}) or a field at a time (t.A = 1), or encodes as they
// are (json.Marshal(t)). A test that does so with a struct of the program says
// nothing about the program.
func filledStructs(pass *analysis.Pass, insp *inspector.Inspector) map[types.Object]bool {
	info := pass.TypesInfo
	filled := map[types.Object]bool{}
	inTest := func(pos token.Pos) bool { return typeutil.IsTestPos(pass, pos) }
	fill := func(e ast.Expr) {
		t := info.TypeOf(e)
		if p, ok := t.(*types.Pointer); ok {
			t = p.Elem()
		}

		if named, ok := t.(*types.Named); ok && (!inTest(e.Pos()) || inTest(named.Obj().Pos())) {
			filled[named.Obj()] = true
		}
	}

	insp.Preorder([]ast.Node{(*ast.CompositeLit)(nil), (*ast.AssignStmt)(nil), (*ast.CallExpr)(nil)}, func(n ast.Node) {
		switch n := n.(type) {
		case *ast.CompositeLit:
			if len(n.Elts) > 0 {
				fill(n)
			}
		case *ast.CallExpr:
			if fn := typeutil.CalleeFunc(info, n); fn != nil && strings.HasPrefix(fn.Name(), "Marshal") {
				for _, arg := range n.Args {
					fill(arg)
				}
			}
		case *ast.AssignStmt:
			for _, l := range n.Lhs {
				if sel, ok := ast.Unparen(l).(*ast.SelectorExpr); ok {
					fill(sel.X)
				}
			}
		}
	})

	return filled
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
	if t == nil {
		return ""
	}

	if typeutil.IsNamedType(t, "time", "Time") {
		return "time.Time"
	}

	basic, ok := t.Underlying().(*types.Basic)
	if !ok {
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
