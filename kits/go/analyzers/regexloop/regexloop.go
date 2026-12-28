// Package regexloop reports a pattern that a loop compiles again on each round.
//
// regexp.Compile parses the pattern and builds a program for it, which takes far
// longer than most matches, so a loop over 10,000 lines spends its time on that.
// staticcheck's SA6000 reports regexp.MatchString in a loop, and leaves Compile alone.
//
// Only a pattern that is the same on each round is reported, because only that one
// can move out of the loop: a constant, or a text made of variables that the loop
// leaves as they are. One that comes from the list which the loop goes over, from a
// call, or that is compiled on the first round alone (if re == nil) passes.
package regexloop

import (
	"go/ast"
	"go/token"
	"go/types"
	"regexp"
	"slices"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

var (
	compiles = []string{"regexp.Compile", "regexp.CompilePOSIX", "regexp.MustCompile", "regexp.MustCompilePOSIX"}
	// repeats names the functions that make the same text of the same arguments.
	repeats = regexp.MustCompile(`^(?:fmt\.Sprint|regexp\.QuoteMeta$|strconv\.|strings\.)`)
)

// Analyzer reports a pattern that is compiled in a loop and is the same on each round.
var Analyzer = &analysis.Analyzer{
	Name: "regexloop",
	Doc:  "report regexp.MustCompile and regexp.Compile of the same pattern on each round of a loop",
	Run:  run,
}

func run(pass *analysis.Pass) (any, error) {
	httpreq.Decls(pass, func(s *httpreq.Scope) {
		ast.PreorderStack(s.Decl, nil, func(n ast.Node, stack []ast.Node) bool {
			call, ok := n.(*ast.CallExpr)
			if !ok || len(call.Args) != 1 {
				return true
			}

			fn := typeutil.CalleeFunc(s.Info, call)
			if fn == nil || !slices.Contains(compiles, fn.FullName()) {
				return true
			}

			if loop := loopAround(s, call, stack); loop != nil && !changes(s, loop, call.Args[0]) {
				pass.Reportf(call.Pos(), "this pattern is the same on each round, and is compiled again on each: "+
					"compile it once before the loop, or in a var of the package")
			}

			return true
		})
	})

	return nil, nil
}

// loopAround returns the innermost loop that runs n on each round, or nil. A closure runs when someone calls it,
// and what stands behind if re == nil runs once, as does what ends in a return.
func loopAround(s *httpreq.Scope, n ast.Node, stack []ast.Node) ast.Node {
	child := n

	for i, at := range slices.Backward(stack) {
		switch at := at.(type) {
		case *ast.FuncLit:
			return nil
		case *ast.BlockStmt:
			if endsLoop(at.List, stack[:i]) {
				return nil
			}
		case *ast.CaseClause:
			if endsLoop(at.Body, stack[:i]) {
				return nil
			}
		case *ast.CommClause:
			if endsLoop(at.Body, stack[:i]) {
				return nil
			}
		case *ast.IfStmt:
			if child == ast.Node(at.Body) && asksNil(s, at, enclosingLoop(stack[:i])) {
				return nil
			}
		case *ast.ForStmt:
			if child != ast.Node(at.Init) {
				return at
			}
		case *ast.RangeStmt:
			if child == ast.Node(at.Body) {
				return at
			}
		}

		child = at
	}

	return nil
}

func enclosingLoop(around []ast.Node) ast.Node {
	for _, n := range slices.Backward(around) {
		switch n.(type) {
		case *ast.FuncLit:
			return nil
		case *ast.ForStmt, *ast.RangeStmt:
			return n
		}
	}

	return nil
}

func endsLoop(body []ast.Stmt, around []ast.Node) bool {
	if !httpreq.Leaves(body) {
		return false
	}

	branch, ok := body[len(body)-1].(*ast.BranchStmt)
	if !ok {
		return true
	}

	if branch.Tok != token.BREAK {
		return branch.Tok != token.CONTINUE
	}

	for _, n := range slices.Backward(around) {
		if branch.Label != nil {
			if labeled, ok := n.(*ast.LabeledStmt); ok && labeled.Label.Name == branch.Label.Name {
				_, isFor := labeled.Stmt.(*ast.ForStmt)
				_, isRange := labeled.Stmt.(*ast.RangeStmt)

				return isFor || isRange
			}

			continue
		}

		switch n.(type) {
		case *ast.ForStmt, *ast.RangeStmt:
			return true
		case *ast.SwitchStmt, *ast.TypeSwitchStmt, *ast.SelectStmt:
			return false
		}
	}

	return false
}

func asksNil(s *httpreq.Scope, ifStmt *ast.IfStmt, loop ast.Node) bool {
	for n := range ast.Preorder(ifStmt.Cond) {
		b, ok := n.(*ast.BinaryExpr)
		if !ok || b.Op != token.EQL {
			continue
		}

		var expr ast.Expr
		switch {
		case types.ExprString(b.Y) == "nil":
			expr = b.X
		case types.ExprString(b.X) == "nil":
			expr = b.Y
		default:
			continue
		}

		if typeutil.IsNamedOrPtr(s.Info.TypeOf(expr), "regexp", "Regexp") {
			return true
		}

		if v := s.Var(root(expr)); v != nil && !typeutil.IsError(v.Type()) && loop != nil && (v.Pos() < loop.Pos() || v.Pos() >= loop.End()) && isAssignedIn(s, ifStmt.Body, v) {
			return true
		}
	}

	return false
}

func isAssignedIn(s *httpreq.Scope, body *ast.BlockStmt, v *types.Var) bool {
	for n := range ast.Preorder(body) {
		if assign, ok := n.(*ast.AssignStmt); ok && slices.ContainsFunc(assign.Lhs, func(e ast.Expr) bool { return s.Var(root(e)) == v }) {
			return true
		}
	}

	return false
}

// changes reports whether the pattern can be another text on the next round of loop.
func changes(s *httpreq.Scope, loop ast.Node, pattern ast.Expr) bool {
	if s.Info.Types[pattern].Value != nil {
		return false
	}

	for n := range ast.Preorder(pattern) {
		switch n := n.(type) {
		case *ast.CallExpr:
			fn := typeutil.CalleeFunc(s.Info, n)
			if !s.Info.Types[n.Fun].IsType() && (fn == nil || !repeats.MatchString(fn.FullName())) {
				return true
			}
		case *ast.UnaryExpr:
			if n.Op == token.ARROW {
				return true
			}
		case *ast.Ident:
			if v, ok := s.Info.Uses[n].(*types.Var); ok && !v.IsField() && isSetIn(s, loop, v, pattern) {
				return true
			}
		}
	}

	return false
}

// isSetIn reports whether loop declares v, gives it a value, or hands it to code that may change it.
func isSetIn(s *httpreq.Scope, loop ast.Node, v *types.Var, pattern ast.Expr) bool {
	if loop.Pos() <= v.Pos() && v.Pos() < loop.End() {
		return true
	}

	_, isPlain := typeutil.Under[*types.Basic](v.Type())
	isIt := func(e ast.Expr) bool { return s.Var(root(e)) == v }

	isSet := false

	ast.Inspect(loop, func(n ast.Node) bool {
		switch n := n.(type) {
		case *ast.AssignStmt:
			isSet = isSet || slices.ContainsFunc(n.Lhs, isIt)
		case *ast.RangeStmt:
			isSet = isSet || n.Key != nil && isIt(n.Key) || n.Value != nil && isIt(n.Value)
		case *ast.IncDecStmt:
			isSet = isSet || isIt(n.X)
		case *ast.UnaryExpr:
			isSet = isSet || n.Op == token.AND && isIt(n.X)
		case *ast.CallExpr:
			sel, isMethod := ast.Unparen(n.Fun).(*ast.SelectorExpr)
			isSet = isSet || !isPlain && (slices.ContainsFunc(n.Args, func(e ast.Expr) bool { return s.Var(e) == v }) || isMethod && isIt(sel.X))
		}

		return !isSet && n != ast.Node(pattern)
	})

	return isSet
}

// root returns the r of r.rules[0].prefix.
func root(e ast.Expr) ast.Expr {
	for {
		switch x := ast.Unparen(e).(type) {
		case *ast.SelectorExpr:
			e = x.X
		case *ast.IndexExpr:
			e = x.X
		case *ast.StarExpr:
			e = x.X
		default:
			return x
		}
	}
}
