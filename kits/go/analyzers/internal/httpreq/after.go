package httpreq

import (
	"go/ast"
	"go/token"
	"slices"
)

// IsAfter reports whether every way to n, inside its function, has gone through a call that isIt knows. One in a
// branch, a loop, a closure or a defer doesn't count, but one in each branch that goes on does:
//
//	if ok { tx.Commit() } else { tx.Rollback() }
func (s *Scope) IsAfter(n ast.Node, isIt func(*ast.CallExpr) bool) bool {
	s.index()

	isItBefore := func(call *ast.CallExpr) bool { return call.End() <= n.Pos() && isIt(call) }

	for child, parent := n, s.parents[n]; parent != nil; child, parent = parent, s.parents[parent] {
		var before []ast.Stmt

		switch parent := parent.(type) {
		case *ast.FuncLit:
			return false
		case *ast.BlockStmt:
			before = parent.List
		case *ast.CaseClause:
			before = parent.Body
		case *ast.CommClause:
			before = parent.Body
		case *ast.IfStmt, *ast.SwitchStmt, *ast.ForStmt, *ast.RangeStmt, *ast.TypeSwitchStmt, *ast.SelectStmt:
			if alwaysRuns(head(parent), isItBefore) {
				return true
			}
		case ast.Stmt: // the arguments before n
			if runsIn(parent, isItBefore) {
				return true
			}
		}

		if i := slices.IndexFunc(before, func(stmt ast.Stmt) bool { return ast.Node(stmt) == child }); i > 0 && alwaysRuns(before[:i], isIt) {
			return true
		}
	}

	return false
}

// head returns what a statement runs before its branches, or its first round.
func head(n ast.Node) []ast.Stmt {
	var parts []ast.Stmt

	switch n := n.(type) {
	case *ast.IfStmt:
		parts = []ast.Stmt{n.Init, &ast.ExprStmt{X: n.Cond}}
	case *ast.SwitchStmt:
		parts = []ast.Stmt{n.Init, &ast.ExprStmt{X: n.Tag}}
	case *ast.TypeSwitchStmt:
		parts = []ast.Stmt{n.Init, n.Assign}
	case *ast.ForStmt:
		parts = []ast.Stmt{n.Init, &ast.ExprStmt{X: n.Cond}}
	case *ast.RangeStmt:
		parts = []ast.Stmt{&ast.ExprStmt{X: n.X}}
	}

	return slices.DeleteFunc(parts, func(stmt ast.Stmt) bool {
		e, ok := stmt.(*ast.ExprStmt)

		return stmt == nil || ok && e.X == nil
	})
}

// alwaysRuns reports whether what comes after the statements is only reached through a call that isIt knows.
func alwaysRuns(list []ast.Stmt, isIt func(*ast.CallExpr) bool) bool {
	return slices.ContainsFunc(list, func(stmt ast.Stmt) bool {
		switch stmt := stmt.(type) {
		case *ast.BlockStmt:
			return alwaysRuns(stmt.List, isIt)
		case *ast.LabeledStmt:
			return alwaysRuns([]ast.Stmt{stmt.Stmt}, isIt)
		case *ast.IfStmt:
			return alwaysRuns(head(stmt), isIt) ||
				stmt.Else != nil && inEach(isIt, [][]ast.Stmt{stmt.Body.List, {stmt.Else}})
		case *ast.SwitchStmt:
			return alwaysRuns(head(stmt), isIt) || inEach(isIt, clauses(stmt.Body))
		case *ast.TypeSwitchStmt:
			return alwaysRuns(head(stmt), isIt) || inEach(isIt, clauses(stmt.Body))
		case *ast.ForStmt, *ast.RangeStmt:
			return alwaysRuns(head(stmt), isIt)
		case *ast.SelectStmt, *ast.DeferStmt, *ast.GoStmt:
			return false
		}

		return runsIn(stmt, isIt)
	})
}

// inEach reports whether each branch that goes on has the call. A break goes on after its switch.
func inEach(isIt func(*ast.CallExpr) bool, branches [][]ast.Stmt) bool {
	return len(branches) > 0 && !slices.ContainsFunc(branches, func(body []ast.Stmt) bool {
		if alwaysRuns(body, isIt) {
			return false
		}

		if !Leaves(body) {
			return true
		}

		last, isBranch := body[len(body)-1].(*ast.BranchStmt)

		return isBranch && last.Tok == token.BREAK && last.Label == nil
	})
}

// clauses returns the cases of a switch, or nil when a value can pass by all of them.
func clauses(body *ast.BlockStmt) [][]ast.Stmt {
	var (
		all        [][]ast.Stmt
		hasDefault bool
	)

	for _, stmt := range body.List {
		if clause, ok := stmt.(*ast.CaseClause); ok {
			all = append(all, clause.Body)
			hasDefault = hasDefault || clause.List == nil
		}
	}

	if !hasDefault {
		return nil
	}

	return all
}

// runsIn reports whether a statement without branches runs such a call.
func runsIn(stmt ast.Stmt, isIt func(*ast.CallExpr) bool) bool {
	found := false

	ast.Inspect(stmt, func(n ast.Node) bool {
		if _, isFunc := n.(*ast.FuncLit); isFunc || found {
			return false
		}

		call, ok := n.(*ast.CallExpr)
		found = ok && isIt(call)

		return !found
	})

	return found
}
