// Package unreadcase reports a field of a test table that the test never reads,
// such as a wantErr that some cases set and no line checks.
//
// The compiler and go vet accept it, because writing a field counts as using it.
// A table is a slice, an array or a map literal of structs whose type is written
// in place or declared in the same function, so that the package shows each use
// of it. The analyzer follows the table through its variable, range loops,
// tests[i] and copies such as tt := tt. As soon as a table or a case is used
// whole, as in run(t, tt) or t.Logf("%+v", tt), it says nothing: what gets the
// case can read each field.
package unreadcase

import (
	"go/ast"
	"go/token"
	"go/types"
	"slices"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports fields of test tables that no test reads.
var Analyzer = &analysis.Analyzer{
	Name:     "unreadcase",
	Doc:      "report a field of a test table that the test never reads",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		var tables []inspector.Cursor

		for file := range insp.Root().Children() {
			if f, ok := file.Node().(*ast.File); !ok || typeutil.IsGenerated(f) || !typeutil.IsTestFile(pass, f) {
				continue
			}

			for c := range file.Preorder((*ast.CompositeLit)(nil)) {
				if lit, isLit := c.Node().(*ast.CompositeLit); isLit && caseOf(pass, lit) != nil {
					tables = append(tables, c)
				}
			}
		}

		if len(tables) == 0 {
			return
		}

		p := newPkg(pass, insp)
		for _, table := range tables {
			p.check(table)
		}
	})
}

// caseOf returns the struct type of the cases in a table literal, or nil when lit
// is something else, or its type is declared where other code can use it.
func caseOf(pass *analysis.Pass, lit *ast.CompositeLit) *types.Struct {
	elem := elemOf(lit)
	if elem == nil {
		return nil
	}

	if _, inPlace := elem.(*ast.StructType); !inPlace && localType(pass, elem) == nil {
		return nil
	}

	str, _ := typeutil.Under[*types.Struct](pass.TypesInfo.TypeOf(elem))

	return str
}

// elemOf returns T of []T{…}, []*T{…}, [n]T{…} and map[K]T{…}, or nil.
func elemOf(lit *ast.CompositeLit) ast.Expr {
	var elem ast.Expr

	switch t := lit.Type.(type) {
	case *ast.ArrayType:
		elem = t.Elt
	case *ast.MapType:
		elem = t.Value
	}

	if ptr, ok := elem.(*ast.StarExpr); ok {
		return ptr.X
	}

	return elem
}

// localType returns the type that e names when a function declares it, or nil.
func localType(pass *analysis.Pass, e ast.Expr) types.Object {
	name, ok := e.(*ast.Ident)
	if !ok {
		return nil
	}

	obj, ok := pass.TypesInfo.Uses[name].(*types.TypeName)
	if !ok || obj.IsAlias() || obj.Pkg() != pass.Pkg || obj.Parent() == pass.Pkg.Scope() {
		return nil
	}

	return obj
}

// pkg is what the files of a package do with its names.
type pkg struct {
	*analysis.Pass

	uses map[types.Object][]inspector.Cursor
	read map[types.Object]bool // the fields that a selector names
}

func newPkg(pass *analysis.Pass, insp *inspector.Inspector) pkg {
	p := pkg{pass, map[types.Object][]inspector.Cursor{}, map[types.Object]bool{}}

	for c := range insp.Root().Preorder((*ast.Ident)(nil)) {
		name, _ := c.Node().(*ast.Ident)

		obj := pass.TypesInfo.Uses[name]
		if obj == nil {
			continue
		}

		p.uses[obj] = append(p.uses[obj], c)

		if sel, ok := c.Parent().Node().(*ast.SelectorExpr); ok && sel.Sel == name {
			p.read[obj] = true
		}
	}

	return p
}

func (p pkg) check(c inspector.Cursor) {
	lit, _ := c.Node().(*ast.CompositeLit)

	// Another use of the type can hold cases of its own.
	if named := localType(p.Pass, elemOf(lit)); named != nil && slices.ContainsFunc(p.uses[named], func(use inspector.Cursor) bool {
		return use.Node().Pos() < lit.Pos() || use.Node().Pos() >= lit.End()
	}) {
		return
	}

	if !p.isTableInView(c) {
		return
	}

	for field := range caseOf(p.Pass, lit).Fields() {
		if !field.Embedded() && field.Name() != "_" && !p.read[field] {
			p.Reportf(field.Pos(), "the test never reads %s, so a case that sets it changes nothing: use it, or delete the field", field.Name())
		}
	}
}

// isTableInView reports whether the package shows all that happens to the table,
// and goes over its cases: for _, tt := range []struct{…}{…}, tests := []struct{…}{…}.
func (p pkg) isTableInView(lit inspector.Cursor) bool {
	if loop, ok := lit.UnparenEnclosing().Parent().Node().(*ast.RangeStmt); ok {
		return loop.Value != nil && p.isCaseInView(loop.Value)
	}

	table := p.declared(holder(lit))
	if table == nil {
		return false
	}

	// A file for another platform can use a table of the whole package.
	if table.Parent() == p.Pkg.Scope() && (table.Exported() || len(p.IgnoredFiles) > 0) {
		return false
	}

	hasCases := false

	for _, use := range p.uses[table] {
		use = use.UnparenEnclosing()

		switch n := use.Parent().Node().(type) {
		case *ast.RangeStmt:
			if n.X != use.Node() || n.Value != nil && !p.isCaseInView(n.Value) {
				return false
			}

			hasCases = hasCases || n.Value != nil
		case *ast.IndexExpr:
			if !p.isUsedByField(use.Parent()) {
				return false
			}

			hasCases = true
		case *ast.CallExpr:
			if fun, ok := n.Fun.(*ast.Ident); !ok || p.TypesInfo.Uses[fun] != types.Universe.Lookup("len") {
				return false
			}
		default:
			return false
		}
	}

	return hasCases
}

// isCaseInView reports whether name declares a variable, and each use of it names a field.
func (p pkg) isCaseInView(name ast.Expr) bool {
	v := p.declared(name)

	return v != nil && !slices.ContainsFunc(p.uses[v], func(use inspector.Cursor) bool { return !p.isUsedByField(use) })
}

// isUsedByField reports tt.want, tests[i].want, and tt := tt when the copy is used by field too.
func (p pkg) isUsedByField(c inspector.Cursor) bool {
	parent := c.UnparenEnclosing().Parent()

	switch n := parent.Node().(type) {
	case *ast.SelectorExpr:
		return true
	case *ast.StarExpr:
		return p.isUsedByField(parent)
	case *ast.UnaryExpr:
		return n.Op == token.AND && p.isUsedByField(parent)
	}

	return p.isCaseInView(holder(c))
}

// holder returns what the statement around c puts it in, or nil.
func holder(c inspector.Cursor) ast.Expr {
	c = c.UnparenEnclosing()
	value, _ := c.Node().(ast.Expr)

	return typeutil.Target(c.Parent().Node(), value)
}

// declared returns the variable that e declares, or nil.
func (p pkg) declared(e ast.Expr) types.Object {
	name, _ := e.(*ast.Ident)

	return p.TypesInfo.Defs[name]
}
