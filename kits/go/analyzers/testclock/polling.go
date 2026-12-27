package testclock

import (
	"go/ast"
	"go/token"
	"go/types"
	"slices"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// A pause between two looks at a condition ends when the condition holds. A
// loop that looks at nothing but the clock, its own counter or a table's row
// is a fixed wait. The TypeScript kit's polling.ts draws the same line, and
// invariants/test-clock.md holds the cases that both must agree on.

// loop is a for statement around a pause.
type loop struct {
	info  *types.Info
	node  ast.Node
	body  *ast.BlockStmt
	label string
	// fn is the function declaration around it, where its variables change.
	fn ast.Node
	// own are the variables that the loop itself moves on: a range's key and
	// value, and what a for's last part changes.
	own map[types.Object]bool
}

// pausesPolling says whether the call at the end of stack is in a loop that
// ends when the thing it looks at happens.
func pausesPolling(info *types.Info, stack []ast.Node) bool {
	for i, n := range slices.Backward(stack) {
		l := loop{info: info, node: n, fn: stack[1], own: map[types.Object]bool{}}
		if labeled, ok := stack[max(i-1, 0)].(*ast.LabeledStmt); ok {
			l.label = labeled.Label.Name
		}

		switch n := n.(type) {
		case *ast.FuncDecl, *ast.FuncLit:
			return false
		case *ast.ForStmt:
			l.body = n.Body
			for _, target := range targets(n.Post) {
				l.own[l.object(target)] = true
			}

			if n.Cond != nil && l.canChange(n.Cond, nil) || l.endsOnChange() {
				return true
			}
		case *ast.RangeStmt:
			l.body = n.Body
			l.own[l.object(n.Key)] = true
			l.own[l.object(n.Value)] = true

			if l.endsOnChange() {
				return true
			}
		}
	}

	return false
}

// endsByCount says whether the range statement at the end of stack has a way
// out, and none that is taken because something changed.
func endsByCount(info *types.Info, stack []ast.Node) bool {
	n, _ := stack[len(stack)-1].(*ast.RangeStmt)
	l := loop{info: info, node: n, body: n.Body, fn: stack[1], own: map[types.Object]bool{}}

	if labeled, ok := stack[len(stack)-2].(*ast.LabeledStmt); ok {
		l.label = labeled.Label.Name
	}

	return l.hasWayOut(func([]ast.Node) bool { return true }) && !l.endsOnChange()
}

// targets returns what a statement writes to.
func targets(stmt ast.Node) []ast.Expr {
	switch stmt := stmt.(type) {
	case *ast.IncDecStmt:
		return []ast.Expr{stmt.X}
	case *ast.AssignStmt:
		return stmt.Lhs
	default:
		return nil
	}
}

// object returns the variable that expr names, or nil.
func (l *loop) object(expr ast.Expr) types.Object {
	id, ok := expr.(*ast.Ident)
	if !ok {
		return nil
	}

	if v, isVar := l.info.ObjectOf(id).(*types.Var); isVar {
		return v
	}

	return nil
}

// root returns the variable at the start of expr: q in q.items[0].name().
func (l *loop) root(expr ast.Expr) types.Object {
	for {
		switch e := ast.Unparen(expr).(type) {
		case *ast.SelectorExpr:
			expr = e.X
		case *ast.CallExpr:
			expr = e.Fun
		case *ast.IndexExpr:
			expr = e.X
		default:
			return l.object(e)
		}
	}
}

// counts says whether expr is the clock, the loop's own variable, or a sum
// with one of them.
func (l *loop) counts(expr ast.Expr) bool {
	switch e := ast.Unparen(expr).(type) {
	case *ast.BinaryExpr:
		return l.counts(e.X) || l.counts(e.Y)
	case *ast.CallExpr:
		if fn := typeutil.CalleeFunc(l.info, e); fn != nil && fn.Pkg() != nil && fn.Pkg().Path() == "time" {
			return true
		}
	}

	root := l.root(expr)

	return root != nil && l.own[root]
}

// canChange says whether expr can have another value after a pause, for a
// reason other than the clock or the loop's own count. seen ends a recursion.
func (l *loop) canChange(expr ast.Expr, seen []types.Object) bool {
	found := false

	ast.Inspect(expr, func(n ast.Node) bool {
		if found {
			return false
		}

		switch n := n.(type) {
		case *ast.BinaryExpr:
			return n.Op == token.LAND || n.Op == token.LOR || !l.counts(n)
		case *ast.UnaryExpr:
			found = n.Op == token.ARROW
		case *ast.CallExpr:
			// len(got) and string(got) change with got.
			if fun := l.info.Types[n.Fun]; fun.IsType() || fun.IsBuiltin() {
				return true
			}

			found = !l.counts(n)

			return false
		case *ast.SelectorExpr:
			field := l.info.Selections[n] != nil
			_, isVar := l.info.ObjectOf(n.Sel).(*types.Var)
			found = isVar && !(field && l.counts(n))

			return false
		case *ast.Ident:
			obj := l.object(n)
			found = obj != nil && !l.own[obj] && !slices.Contains(seen, obj) && l.variableChanges(obj, append(seen, obj))
		}

		return !found
	})

	return found
}

// variableChanges says whether obj is set from something that can change: in
// the loop, or in a function that runs beside it.
func (l *loop) variableChanges(obj types.Object, seen []types.Object) bool {
	if obj.Parent() == obj.Pkg().Scope() {
		return true
	}

	found := false

	var beside []ast.Node

	ast.Inspect(l.fn, func(n ast.Node) bool {
		if n == nil || found {
			return false
		}

		inLoop := n.Pos() >= l.node.Pos() && n.End() <= l.node.End()
		inBeside := slices.ContainsFunc(beside, func(fn ast.Node) bool { return n.Pos() >= fn.Pos() && n.End() <= fn.End() })

		switch n := n.(type) {
		case *ast.FuncLit:
			if l.node.Pos() < n.Pos() || l.node.End() > n.End() {
				beside = append(beside, n)
			}
		case *ast.UnaryExpr:
			// Something else holds its address, and can set it.
			found = n.Op == token.AND && l.object(ast.Unparen(n.X)) == obj
		case *ast.IncDecStmt:
			found = inBeside && l.object(n.X) == obj
		case *ast.AssignStmt:
			for i, target := range n.Lhs {
				if l.object(target) != obj {
					continue
				}

				value := n.Rhs[min(i, len(n.Rhs)-1)]
				found = found || inBeside || inLoop && l.canChange(value, seen)
			}
		}

		return !found
	})

	return found
}

// endsOnChange says whether a return or a break ends the loop because
// something changed: if ready() { return }.
func (l *loop) endsOnChange() bool { return l.hasWayOut(l.isAnswer) }

// hasWayOut says whether a return or a break that is so ends the loop.
func (l *loop) hasWayOut(is func(stack []ast.Node) bool) bool {
	var (
		found bool
		stack []ast.Node
	)

	ast.Inspect(l.body, func(n ast.Node) bool {
		if n == nil {
			stack = stack[:len(stack)-1]

			return true
		}

		if _, isFunc := n.(*ast.FuncLit); isFunc || found {
			return false
		}

		stack = append(stack, n)
		found = l.leaves(stack) && is(stack)

		return true
	})

	return found
}

// leaves says whether the last node of stack is a return, or a break that ends
// the loop: one with its label, or one in no inner loop, switch or select.
func (l *loop) leaves(stack []ast.Node) bool {
	switch n := stack[len(stack)-1].(type) {
	case *ast.ReturnStmt:
		return true
	case *ast.BranchStmt:
		if n.Tok != token.BREAK || n.Label != nil {
			return n.Tok == token.BREAK && n.Label.Name == l.label
		}

		return !slices.ContainsFunc(stack, func(n ast.Node) bool {
			switch n.(type) {
			case *ast.ForStmt, *ast.RangeStmt, *ast.SwitchStmt, *ast.TypeSwitchStmt, *ast.SelectStmt:
				return true
			default:
				return false
			}
		})
	default:
		return false
	}
}

// isAnswer says whether the way out at the end of stack is taken because
// something changed.
func (l *loop) isAnswer(stack []ast.Node) bool {
	for i, n := range slices.Backward(stack[:len(stack)-1]) {
		switch n := n.(type) {
		case *ast.IfStmt:
			// A failure ends the loop: that is not what it waits for.
			if stack[i+1] == n.Body && l.isFailure(n.Cond) {
				return false
			}

			if l.canChange(n.Cond, nil) {
				return true
			}
		case *ast.SwitchStmt:
			if n.Tag != nil && l.canChange(n.Tag, nil) {
				return true
			}
		case *ast.CaseClause:
			if slices.ContainsFunc(n.List, func(e ast.Expr) bool { return l.canChange(e, nil) }) {
				return true
			}
		case *ast.CommClause:
			if n.Comm != nil {
				return true
			}
		}
	}

	return false
}

// isFailure matches err != nil.
func (l *loop) isFailure(cond ast.Expr) bool {
	check, ok := ast.Unparen(cond).(*ast.BinaryExpr)
	if !ok || check.Op != token.NEQ || !l.info.Types[check.Y].IsNil() {
		return false
	}

	return types.Identical(l.info.TypeOf(check.X), types.Universe.Lookup("error").Type())
}
