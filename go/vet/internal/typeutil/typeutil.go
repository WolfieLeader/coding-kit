// Package typeutil provides shared AST and go/types helpers for kit-vet analyzers.
package typeutil

import (
	"go/ast"
	"go/token"
	"go/types"
	"os"
	"reflect"
	"slices"
	"strconv"
	"strings"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"
)

// RunInspect runs fn with the pass's AST inspector and returns (nil, nil) as
// required by go/analysis for analyzers with nil ResultType.
func RunInspect(pass *analysis.Pass, fn func(*inspector.Inspector)) (any, error) {
	if insp, ok := pass.ResultOf[inspect.Analyzer].(*inspector.Inspector); ok {
		fn(insp)
	}

	return nil, nil
}

// RoleEnv names the environment variable that holds the project's role
// (service, library, or cli). Leave it empty to run every role-gated analyzer.
const RoleEnv = "CODING_KIT_ROLE"

// Role returns the project's role, or "" when it is unknown.
func Role() string {
	return os.Getenv(RoleEnv)
}

// IsGenerated reports whether f carries a standard Go generated-file header.
func IsGenerated(f *ast.File) bool {
	return ast.IsGenerated(f)
}

// IsTestFile reports whether f is a Go test source file.
func IsTestFile(pass *analysis.Pass, f *ast.File) bool {
	name := pass.Fset.Position(f.Pos()).Filename

	return strings.HasSuffix(name, "_test.go")
}

// HasBuildTag reports whether f has a //go:build directive naming any of tags.
func HasBuildTag(f *ast.File, tags ...string) bool {
	for _, group := range f.Comments {
		if group.Pos() >= f.Package {
			break
		}

		for _, comment := range group.List {
			rest, ok := strings.CutPrefix(comment.Text, "//go:build ")
			if !ok {
				continue
			}

			lower := strings.ToLower(rest)
			for _, tag := range tags {
				if strings.Contains(lower, strings.ToLower(tag)) {
					return true
				}
			}
		}
	}

	return false
}

// IsNamedType reports whether t is the named type pkgPath.name (not a pointer).
func IsNamedType(t types.Type, pkgPath, name string) bool {
	if t == nil {
		return false
	}

	named, ok := types.Unalias(t).(*types.Named)
	if !ok {
		return false
	}

	obj := named.Obj()
	if obj == nil || obj.Name() != name {
		return false
	}

	pkg := obj.Pkg()

	return pkg != nil && pkg.Path() == pkgPath
}

// IsNamedOrPtr reports whether t is pkgPath.name or *pkgPath.name.
func IsNamedOrPtr(t types.Type, pkgPath, name string) bool {
	if t == nil {
		return false
	}

	if ptr, ok := types.Unalias(t).(*types.Pointer); ok {
		t = ptr.Elem()
	}

	return IsNamedType(t, pkgPath, name)
}

// IsNamedTypeSuffix reports whether t (or *t) is a named type whose package path
// equals pkgSuffix or ends with "/"+pkgSuffix and whose name is typeName.
func IsNamedTypeSuffix(t types.Type, pkgSuffix, typeName string) bool {
	if t == nil {
		return false
	}

	if ptr, ok := types.Unalias(t).(*types.Pointer); ok {
		t = ptr.Elem()
	}

	named, ok := types.Unalias(t).(*types.Named)
	if !ok {
		return false
	}

	obj := named.Obj()
	if obj == nil || obj.Name() != typeName || obj.Pkg() == nil {
		return false
	}

	p := obj.Pkg().Path()

	return p == pkgSuffix || strings.HasSuffix(p, "/"+pkgSuffix)
}

// CalleeFunc resolves the *types.Func called by call, or nil for non-function calls.
func CalleeFunc(info *types.Info, call *ast.CallExpr) *types.Func {
	if info == nil || call == nil {
		return nil
	}

	fun := ast.Unparen(call.Fun)
	if idx, ok := fun.(*ast.IndexExpr); ok {
		fun = ast.Unparen(idx.X)
	} else if idxList, ok := fun.(*ast.IndexListExpr); ok {
		fun = ast.Unparen(idxList.X)
	}

	switch fn := fun.(type) {
	case *ast.Ident:
		if obj, ok := info.Uses[fn].(*types.Func); ok {
			return obj
		}
	case *ast.SelectorExpr:
		if sel, ok := info.Selections[fn]; ok {
			if obj, ok := sel.Obj().(*types.Func); ok {
				return obj
			}
		}

		if obj, ok := info.Uses[fn.Sel].(*types.Func); ok {
			return obj
		}
	}

	return nil
}

// IsFunc reports whether fn is pkgPath.name (package-level function).
func IsFunc(fn *types.Func, pkgPath, name string) bool {
	if fn == nil || fn.Name() != name || fn.Pkg() == nil {
		return false
	}

	sig, ok := fn.Type().(*types.Signature)
	if !ok || sig.Recv() != nil {
		return false
	}

	return fn.Pkg().Path() == pkgPath
}

// IsMethod reports whether fn is a method named name on pkgPath.typeName (value or pointer).
func IsMethod(fn *types.Func, pkgPath, typeName, name string) bool {
	if fn == nil || fn.Name() != name {
		return false
	}

	sig, ok := fn.Type().(*types.Signature)
	if !ok || sig.Recv() == nil {
		return false
	}

	return IsNamedOrPtr(sig.Recv().Type(), pkgPath, typeName)
}

// ImportsPath reports whether file imports pkgPath.
func ImportsPath(file *ast.File, pkgPath string) bool {
	want := `"` + pkgPath + `"`
	for _, imp := range file.Imports {
		if imp.Path != nil && imp.Path.Value == want {
			return true
		}
	}

	return false
}

// JSONTag extracts the json struct tag value and its comma-separated options.
// Returns ("", nil, false) when the field has no json tag or has json:"-".
func JSONTag(field *ast.Field) (string, []string, bool) {
	if field.Tag == nil {
		return "", nil, false
	}

	unquoted, err := strconv.Unquote(field.Tag.Value)
	if err != nil {
		return "", nil, false
	}

	val, ok := reflect.StructTag(unquoted).Lookup("json")
	if !ok || val == "-" {
		return "", nil, false
	}

	parts := strings.Split(val, ",")

	return parts[0], parts[1:], true
}

// HasTagOption reports whether opts contains opt or an option with prefix opt+":".
func HasTagOption(opts []string, opt string) bool {
	return slices.ContainsFunc(opts, func(s string) bool {
		return s == opt || strings.HasPrefix(s, opt+":")
	})
}

// IsExportedField reports whether field declares at least one exported identifier
// (or is an anonymous embedded exported type).
func IsExportedField(field *ast.Field) bool {
	if len(field.Names) == 0 {
		return false
	}

	return slices.ContainsFunc(field.Names, func(id *ast.Ident) bool {
		return id.IsExported()
	})
}

// IsContextRoot reports whether call is context.Background() or context.TODO().
func IsContextRoot(info *types.Info, call *ast.CallExpr) bool {
	fn := CalleeFunc(info, call)

	return IsFunc(fn, "context", "Background") || IsFunc(fn, "context", "TODO")
}

// IsZeroInt reports whether expr is the integer literal 0.
func IsZeroInt(expr ast.Expr) bool {
	lit, ok := ast.Unparen(expr).(*ast.BasicLit)

	return ok && lit.Kind == token.INT && lit.Value == "0"
}
