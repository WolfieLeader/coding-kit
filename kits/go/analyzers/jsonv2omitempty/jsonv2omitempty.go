// Package jsonv2omitempty reports json:"...,omitempty" on bool, numeric, or
// time.Time fields in packages where a file imports encoding/json/v2.
//
// In encoding/json/v2, omitempty omits empty JSON values ("", [], {}, null),
// not Go zero values (0, false, zero time.Time); use omitzero instead. The
// gate is the package, not the file, because a struct is often declared in
// one file and marshaled in another; a file that imports encoding/json (v1)
// and not v2 is left alone, since its structs are v1's.
package jsonv2omitempty

import (
	"go/ast"
	"go/types"
	"slices"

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

		insp.WithStack([]ast.Node{(*ast.File)(nil), (*ast.StructType)(nil)}, func(n ast.Node, push bool, _ []ast.Node) bool {
			if !push {
				return false
			}

			if f, isFile := n.(*ast.File); isFile {
				v1Only := typeutil.ImportsPath(f, "encoding/json") && !typeutil.ImportsPath(f, v2)

				return !typeutil.IsGenerated(f) && !v1Only
			}

			if st, isStruct := n.(*ast.StructType); isStruct && st.Fields != nil {
				checkFields(pass, st.Fields.List)
			}

			return true
		})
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
