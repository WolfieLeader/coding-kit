package httpreq

import (
	"go/ast"
	"go/token"
	"go/types"
	"slices"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// LoopsAround returns the loops that run n on each round, the innermost first. The stack holds what stands around n.
// A closure runs when someone calls it, so only one that is called where it stands counts: func() { … }().
// What stands behind if re == nil runs once, as does what ends in a return.
func (s *Scope) LoopsAround(n ast.Node, stack []ast.Node) []ast.Node {
	var loops []ast.Node

	child := n

	for i, at := range slices.Backward(stack) {
		switch at := at.(type) {
		case *ast.FuncLit:
			if !isCalledHere(at, stack[:i]) {
				return loops
			}
		case *ast.BlockStmt:
			if !isBodyOfFunc(stack[:i]) && endsLoop(at.List, stack[:i]) {
				return loops
			}
		case *ast.CaseClause:
			if endsLoop(at.Body, stack[:i]) {
				return loops
			}
		case *ast.CommClause:
			if endsLoop(at.Body, stack[:i]) {
				return loops
			}
		case *ast.IfStmt:
			if child == ast.Node(at.Body) && s.asksNil(at, enclosingLoop(stack[:i])) {
				return loops
			}
		case *ast.ForStmt:
			if child != ast.Node(at.Init) {
				loops = append(loops, at)
			}
		case *ast.RangeStmt:
			if child == ast.Node(at.Body) {
				loops = append(loops, at)
			}
		}

		child = at
	}

	return loops
}

// Sets reports whether loop declares v, gives it a value or takes its address, so that the next round can find another one in it.
func (s *Scope) Sets(loop ast.Node, v *types.Var) bool {
	if loop.Pos() <= v.Pos() && v.Pos() < loop.End() {
		return true
	}

	isIt := func(e ast.Expr) bool { return e != nil && s.Var(Root(e)) == v }

	for n := range ast.Preorder(loop) {
		switch n := n.(type) {
		case *ast.AssignStmt:
			if slices.ContainsFunc(n.Lhs, isIt) {
				return true
			}
		case *ast.RangeStmt:
			if isIt(n.Key) || isIt(n.Value) {
				return true
			}
		case *ast.IncDecStmt:
			if isIt(n.X) {
				return true
			}
		case *ast.UnaryExpr:
			if n.Op == token.AND && isIt(n.X) {
				return true
			}
		}
	}

	return false
}

// isCalledHere reports func() { … }(), but not after go or defer.
func isCalledHere(fn *ast.FuncLit, around []ast.Node) bool {
	for i, n := range slices.Backward(around) {
		if _, isParen := n.(*ast.ParenExpr); isParen {
			continue
		}

		call, ok := n.(*ast.CallExpr)
		if !ok || ast.Unparen(call.Fun) != ast.Expr(fn) || i == 0 {
			return false
		}

		switch around[i-1].(type) {
		case *ast.GoStmt, *ast.DeferStmt:
			return false
		}

		return true
	}

	return false
}

// isBodyOfFunc reports the body of a closure, whose return doesn't end the loop.
func isBodyOfFunc(around []ast.Node) bool {
	if len(around) == 0 {
		return false
	}

	_, ok := around[len(around)-1].(*ast.FuncLit)

	return ok
}

// enclosingLoop returns the innermost loop, or nil when a function that runs later stands before it.
func enclosingLoop(around []ast.Node) ast.Node {
	for i, n := range slices.Backward(around) {
		switch n := n.(type) {
		case *ast.FuncLit:
			if !isCalledHere(n, around[:i]) {
				return nil
			}
		case *ast.ForStmt, *ast.RangeStmt:
			return n
		}
	}

	return nil
}

// endsLoop reports statements that end the loop around them, so that they run on one round.
func endsLoop(body []ast.Stmt, around []ast.Node) bool {
	if !Leaves(body) {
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

// asksNil reports if re == nil { re = … }: the first round gives a value to a variable that stands before the loop.
// Not if cache[id] == nil { cache[id] = … }: each key has a first round of its own.
func (s *Scope) asksNil(ifStmt *ast.IfStmt, loop ast.Node) bool {
	for n := range ast.Preorder(ifStmt.Cond) {
		b, ok := n.(*ast.BinaryExpr)
		if !ok || b.Op != token.EQL {
			continue
		}

		expr := ast.Unparen(b.X)
		if s.Info.Types[expr].IsNil() {
			expr = ast.Unparen(b.Y)
		} else if !s.Info.Types[b.Y].IsNil() {
			continue
		}

		if !typeutil.IsError(s.Info.TypeOf(expr)) && loop != nil && s.isAssignedIn(ifStmt.Body, expr) && s.isSameEachRound(loop, expr) {
			return true
		}
	}

	return false
}

// isAssignedIn reports whether body gives a value to e: r.re in r.re = compile().
func (s *Scope) isAssignedIn(body ast.Node, e ast.Expr) bool {
	text := types.ExprString(e)

	for n := range ast.Preorder(body) {
		if assign, ok := n.(*ast.AssignStmt); ok && slices.ContainsFunc(assign.Lhs, func(to ast.Expr) bool { return types.ExprString(ast.Unparen(to)) == text }) {
			return true
		}
	}

	return false
}

// isSameEachRound reports whether h.rule.re is one place in all the rounds of loop: h stands before it, and neither
// h nor h.rule gets a value in it.
func (s *Scope) isSameEachRound(loop ast.Node, e ast.Expr) bool {
	for {
		switch x := ast.Unparen(e).(type) {
		case *ast.Ident:
			v := s.Var(x)

			return v != nil && (v.Pos() < loop.Pos() || loop.End() <= v.Pos())
		case *ast.SelectorExpr:
			e = x.X
		case *ast.StarExpr:
			e = x.X
		default:
			return false
		}

		if s.isAssignedIn(loop, e) {
			return false
		}
	}
}

// Root returns the r of r.rules[0].prefix.
func Root(e ast.Expr) ast.Expr {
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
