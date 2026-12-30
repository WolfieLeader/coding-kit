package httpreq

import (
	"go/ast"
	"go/token"
	"go/types"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// pkg knows what the whole package declares, and reads it once someone asks.
type pkg struct {
	pass *analysis.Pass

	starts    map[*types.Var]ast.Expr // what each variable of the package starts with
	functions map[*types.Func]*ast.FuncDecl
	scopes    map[ast.Decl]*Scope // outside tests and generated files
}

func (p *pkg) funcs() map[*types.Func]*ast.FuncDecl {
	p.index()

	return p.functions
}

// start returns what a variable of the package starts with, or nil when other
// code gives it something else: a flag, or a value from the config.
func (p *pkg) start(v *types.Var) ast.Expr {
	p.index()

	return p.starts[v]
}

func (p *pkg) index() {
	if p.starts != nil {
		return
	}

	p.starts, p.functions = map[*types.Var]ast.Expr{}, map[*types.Func]*ast.FuncDecl{}

	for _, f := range p.pass.Files {
		for _, decl := range f.Decls {
			switch decl := decl.(type) {
			case *ast.FuncDecl:
				if fn, ok := p.pass.TypesInfo.Defs[decl.Name].(*types.Func); ok {
					p.functions[fn] = decl
				}
			case *ast.GenDecl:
				p.indexVars(decl)
			}
		}
	}

	for _, f := range p.pass.Files {
		if !typeutil.IsTestFile(p.pass, f) {
			p.dropChanged(f)
		}
	}
}

func (p *pkg) indexVars(decl *ast.GenDecl) {
	for _, spec := range decl.Specs {
		values, ok := spec.(*ast.ValueSpec)
		if !ok || len(values.Names) != len(values.Values) {
			continue
		}

		for i, name := range values.Names {
			if v, ok := p.pass.TypesInfo.Defs[name].(*types.Var); ok {
				p.starts[v] = values.Values[i]
			}
		}
	}
}

func (p *pkg) dropChanged(f *ast.File) {
	drop := func(e ast.Expr) {
		if id, ok := ast.Unparen(e).(*ast.Ident); ok {
			if v, ok := p.pass.TypesInfo.Uses[id].(*types.Var); ok {
				delete(p.starts, v)
			}
		}
	}

	for n := range ast.Preorder(f) {
		switch n := n.(type) {
		case *ast.AssignStmt:
			for _, to := range n.Lhs {
				drop(to)
			}
		case *ast.UnaryExpr:
			if n.Op == token.AND {
				drop(n.X)
			}
		}
	}
}
