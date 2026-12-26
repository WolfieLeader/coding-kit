package sqltext

import (
	"go/ast"
	"go/types"
	"slices"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// reportUnwritten holds every query to one yes-or-no question: was its text written in the
// code? It doesn't ask where another text comes from, so there is nothing to guess.
func reportUnwritten(pass *analysis.Pass, files []*ast.File) {
	vars := readVars(pass.TypesInfo, files)

	for _, f := range files {
		if typeutil.IsGenerated(f) {
			continue
		}

		called := map[*ast.Ident]bool{}

		ast.Inspect(f, func(n ast.Node) bool {
			switch n := n.(type) {
			case *ast.CallExpr:
				sig, ok := typeutil.Under[*types.Signature](pass.TypesInfo.TypeOf(n.Fun))
				if !ok || pass.TypesInfo.Types[n.Fun].IsType() {
					return true
				}

				called[typeutil.UsedIdent(n.Fun)] = true

				fn := typeutil.CalleeFunc(pass.TypesInfo, n)
				for _, at := range textArgs(pass, fn, sig) {
					text := n.Args[min(at, len(n.Args)-1)] // run(both()) has one argument
					if isQueryText(pass.TypesInfo, fn, text) && !vars.isWritten(text) {
						pass.Reportf(text.Pos(), "%s isn't written in the code: use a constant, send values as parameters, and build a text that changes from query.SQL, the type in coding-kit's kits/go/templates/query/", types.ExprString(text))
					}
				}
			case *ast.Ident:
				fn, ok := pass.TypesInfo.Uses[n].(*types.Func)
				if ok && !called[n] && len(textArgs(pass, fn, fn.Signature())) > 0 {
					pass.Reportf(n.Pos(), "%s runs a query, and who gets it as a function can give it any text: pass on what it belongs to, and call it there", n.Name)
				}
			}

			return true
		})
	}
}

// textArgs returns which arguments of a call are the text of a query. fn is nil for a variable,
// and in Store.Find(store, text) sig has the receiver too.
func textArgs(pass *analysis.Pass, fn *types.Func, sig *types.Signature) []int {
	params := slices.Collect(sig.Params().Variables())

	if fn != nil && fn.Pkg() != nil && (fn.Pkg().Path() == "gorm.io/gorm" || fn.Pkg().Path() == "github.com/uptrace/bun") {
		if at := queryArg(fn); at >= 0 {
			return []int{at + len(params) - fn.Signature().Params().Len()}
		}
		return nil
	}
	if fn != nil && fn.Pkg() != nil && drivers.MatchString(fn.Pkg().Path()) {
		if at := slices.IndexFunc(params, func(v *types.Var) bool {
			return isString(v.Type()) && (v.Name() == "query" || v.Name() == "sql") // so in all of them
		}); at >= 0 {
			return []int{at}
		}

		return nil
	}

	var texts []int
	if at := driverText(sig); at >= 0 {
		texts = append(texts, at)
	}

	if fn != nil { // a library that runs the text it gets
		receiver := len(params) - fn.Signature().Params().Len()
		for _, p := range flowsOf(pass, fn).Runs {
			if at := p.At + receiver; isString(params[at].Type()) && !slices.Contains(texts, at) {
				texts = append(texts, at)
			}
		}
	}

	return texts
}

// driverText returns which parameter is the text in a function that takes and returns what one
// of the driver's does, or -1. A call through an interface can run the driver's function only
// with such a type.
func driverText(sig *types.Signature) int {
	at, answers := sig.Params().Len()-1, []string{"Stmt", "StatementDescription", "MultiResultReader"} // in Prepare, the last one

	if sig.Variadic() { // Query(ctx, sql, args ...any)
		args, ok := sig.Params().At(at).Type().(*types.Slice)
		if !ok || !types.Identical(args.Elem(), types.NewInterfaceType(nil, nil)) {
			return -1
		}

		at, answers = at-1, []string{"CommandTag", "QueuedQuery", "Result", "Row", "Rows"}
	}

	if at < 0 || !isString(sig.Params().At(at).Type()) || !slices.ContainsFunc(slices.Collect(sig.Results().Variables()), func(v *types.Var) bool {
		return isDriver(v) && slices.Contains(answers, typeutil.TypeName(v.Type()))
	}) {
		return -1
	}

	return at
}

// vars knows which variables are only ever given text that was written in the code.
type vars struct {
	info    *types.Info
	written map[types.Object]bool
	given   map[types.Object][]ast.Expr
}

func readVars(info *types.Info, files []*ast.File) vars {
	v := vars{info: info, written: map[types.Object]bool{}, given: map[types.Object][]ast.Expr{}}

	for _, f := range files {
		ast.Inspect(f, v.read)
	}

	for again := true; again; { // until no variable is given another text
		again = false

		for to, values := range v.given {
			if v.written[to] && slices.ContainsFunc(values, func(e ast.Expr) bool { return !v.isWritten(e) }) {
				v.written[to], again = false, true
			}
		}
	}

	return v
}

func (v vars) read(n ast.Node) bool {
	switch n := n.(type) {
	case *ast.FuncDecl: // its text counts, because reportUnwritten holds every call of it
		if sig, ok := v.info.TypeOf(n.Name).(*types.Signature); ok && driverText(sig) >= 0 {
			v.written[sig.Params().At(driverText(sig))] = true
		}
	case *ast.ValueSpec:
		for i, name := range n.Names {
			switch def := v.info.Defs[name]; {
			case def.Exported() && def.Parent() == def.Pkg().Scope(): // another package can set it
			case n.Values == nil:
				v.written[def] = true // empty, or an embedded file
			default:
				v.give(name, n.Values, i)
			}
		}
	case *ast.AssignStmt:
		for i, to := range n.Lhs {
			v.give(to, n.Rhs, i)
		}
	case *ast.RangeStmt:
		v.give(n.Key, nil, 0)

		each := []ast.Expr{nil}
		if list, ok := n.X.(*ast.CompositeLit); ok {
			each = list.Elts
		}

		for i := range each {
			v.give(n.Value, each, i)
		}
	case *ast.UnaryExpr: // of a text, only &text
		v.give(n.X, nil, 0)
	}

	return true
}

// give notes that a variable gets values[at], or something unknown, as b does in a, b := f().
func (v vars) give(to ast.Expr, values []ast.Expr, at int) {
	name, ok := ast.Unparen(to).(*ast.Ident)
	if !ok {
		return
	}

	var value ast.Expr
	if at < len(values) {
		value = values[at]
	}

	obj := v.info.ObjectOf(name)
	v.given[obj] = append(v.given[obj], value)

	if v.info.Defs[name] != nil {
		v.written[obj] = true
	}
}

// isWritten reports a constant, a variable that holds such text, a query.SQL, and these joined by +.
func (v vars) isWritten(text ast.Expr) bool {
	switch e := ast.Unparen(text).(type) {
	case *ast.Ident:
		if v.written[v.info.ObjectOf(e)] {
			return true
		}
	case *ast.BinaryExpr:
		return v.isWritten(e.X) && v.isWritten(e.Y)
	case *ast.CallExpr:
		if sel, ok := e.Fun.(*ast.SelectorExpr); ok && sel.Sel.Name == "String" && isSQL(v.info.TypeOf(sel.X)) {
			return true
		}
	}

	return v.info.Types[text].Value != nil
}

// isSQL reports the type query.SQL of the kit's template, which only its own package can fill.
func isSQL(t types.Type) bool {
	s, ok := typeutil.Under[*types.Struct](t)

	return ok && typeutil.TypeName(t) == "SQL" && !slices.ContainsFunc(slices.Collect(s.Fields()), (*types.Var).Exported)
}
