package origincheck

import (
	"go/ast"
	"go/token"
	"go/types"
	"slices"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
)

// inRounds reports whether one round of a loop can run a, and another b, on the same answer:
//
//	for _, name := range names {
//		if name == "Origin" { a } else { b }
//	}
//
// The caller has asked already whether one round can run both.
func inRounds(s *httpreq.Scope, a, b *ast.CallExpr) bool {
	if s.Func(a) != s.Func(b) {
		return false
	}

	toA, toB := pathTo(s, a), pathTo(s, b)
	if b.Pos() < a.Pos() {
		toA, toB = toB, toA
	}

	split := 0
	for toA[split] == toB[split] {
		split++
	}

	for i, loop := range slices.Backward(toA[:split]) {
		switch loop.(type) {
		case *ast.FuncLit:
			return false
		case *ast.ForStmt, *ast.RangeStmt:
			answer := answerOf(s, a, loop)
			if answer != "" && answer == answerOf(s, b, loop) && (goesOn(toA, i) || goesOn(toB, i)) && picksByRound(s, loop, toA, toB, split) {
				return true
			}
		}
	}

	return false
}

// pathTo returns what stands around n, from the declaration down to n.
func pathTo(s *httpreq.Scope, n ast.Node) []ast.Node {
	var path []ast.Node

	ast.PreorderStack(s.Decl, nil, func(at ast.Node, stack []ast.Node) bool {
		if at == n {
			path = append(slices.Clone(stack), at)
		}

		return path == nil
	})

	return path
}

// answerOf returns the w.Header() that call sets a header on, or "" when it can be another one on each round of loop.
func answerOf(s *httpreq.Scope, call *ast.CallExpr, loop ast.Node) string {
	sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr)
	if !ok {
		return ""
	}

	on := ast.Unparen(sel.X)
	if held := s.Held(on); len(held) == 1 && types.Identical(s.Info.TypeOf(held[0]), s.Info.TypeOf(on)) {
		on = held[0] // the w.Header() of h := w.Header()
	}

	for e := on; ; {
		switch x := ast.Unparen(e).(type) {
		case *ast.SelectorExpr:
			e = x.X
		case *ast.CallExpr:
			if len(x.Args) > 0 {
				return ""
			}

			e = x.Fun
		case *ast.Ident:
			if v := s.Var(x); v == nil || isSetIn(s, loop, v) {
				return ""
			}

			return types.ExprString(on)
		default:
			return ""
		}
	}
}

// goesOn reports whether the loop at path[at] can run another round after the end of path.
func goesOn(path []ast.Node, at int) bool {
	for i := len(path) - 1; i > at; i-- {
		var body []ast.Stmt

		switch n := path[i].(type) {
		case *ast.BlockStmt:
			body = n.List
		case *ast.CaseClause:
			body = n.Body
		case *ast.CommClause:
			body = n.Body
		}

		if !httpreq.Leaves(body) {
			continue
		}

		branch, ok := body[len(body)-1].(*ast.BranchStmt)
		if !ok {
			return false
		}

		to := targetOf(path[:i], branch)
		if to < at || to == at && branch.Tok != token.CONTINUE {
			return false
		}

		if to == at {
			return true
		}

		i = to
	}

	return true
}

// targetOf returns where in path the loop, switch or select stands that branch ends or goes on with, or -1.
func targetOf(path []ast.Node, branch *ast.BranchStmt) int {
	for i, n := range slices.Backward(path) {
		if branch.Label != nil {
			if label, ok := n.(*ast.LabeledStmt); ok && label.Label.Name == branch.Label.Name && branch.Tok != token.GOTO {
				return i + 1
			}

			continue
		}

		switch n.(type) {
		case *ast.ForStmt, *ast.RangeStmt:
			return i
		case *ast.SwitchStmt, *ast.TypeSwitchStmt, *ast.SelectStmt:
			if branch.Tok == token.BREAK {
				return i
			}
		}
	}

	return -1
}

// picksByRound reports whether what decides between the two paths can be another on the next round of loop.
func picksByRound(s *httpreq.Scope, loop ast.Node, toA, toB []ast.Node, split int) bool {
	var asked []ast.Node

	switch clause := toA[split].(type) {
	case *ast.CommClause:
		return true // whichever channel is ready
	case *ast.CaseClause:
		if sw, ok := toA[split-2].(*ast.SwitchStmt); ok && sw.Tag == nil && len(clause.List) > 0 {
			asked = questions(toA[split : split+1])
		} else {
			asked = append(questions(toA[split-2:split+1]), questions(toB[split:split+1])...)
		}
	default:
		if either, ok := toA[split-1].(*ast.IfStmt); ok {
			asked = []ast.Node{either.Cond}
		} else {
			asked = questions(toA[split:]) // the first one leaves before the second one
		}
	}

	return slices.ContainsFunc(asked, func(question ast.Node) bool {
		for n := range ast.Preorder(question) {
			if id, ok := n.(*ast.Ident); ok && s.Var(id) != nil && isSetIn(s, loop, s.Var(id)) {
				return true
			}
		}

		return false
	})
}

// questions returns the conditions of each if and switch in path.
func questions(path []ast.Node) []ast.Node {
	var asked []ast.Node

	for _, n := range path {
		switch n := n.(type) {
		case *ast.IfStmt:
			asked = append(asked, n.Cond)
		case *ast.SwitchStmt:
			if n.Tag != nil {
				asked = append(asked, n.Tag)
			}
		case *ast.TypeSwitchStmt:
			asked = append(asked, n.Assign)
		case *ast.CaseClause:
			for _, e := range n.List {
				asked = append(asked, e)
			}
		}
	}

	return asked
}

// isSetIn reports whether loop declares v or gives it another value.
func isSetIn(s *httpreq.Scope, loop ast.Node, v *types.Var) bool {
	if loop.Pos() <= v.Pos() && v.Pos() < loop.End() {
		return true
	}

	isIt := func(e ast.Expr) bool { return e != nil && s.Var(e) == v }

	for n := range ast.Preorder(loop) {
		switch n := n.(type) {
		case *ast.AssignStmt:
			if slices.ContainsFunc(n.Lhs, isIt) {
				return true
			}
		case *ast.IncDecStmt:
			if isIt(n.X) {
				return true
			}
		case *ast.RangeStmt:
			if isIt(n.Key) || isIt(n.Value) {
				return true
			}
		}
	}

	return false
}
