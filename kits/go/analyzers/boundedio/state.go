package boundedio

import (
	"go/ast"
	"go/token"
	"go/types"
	"maps"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
)

// state is what the walk knows at one place of a function.
type state struct {
	// bounded holds each request whose Body, and each variable that, got a limit on every way here.
	bounded map[types.Object]bool
	// raw holds each variable that is, on some way here, a request's body without one.
	raw map[types.Object]bool
	// bodies holds each variable made of a request's body, and inflated the ones that decompress it.
	bodies, inflated map[types.Object]bool
}

func newState() state {
	return state{
		bounded: map[types.Object]bool{}, raw: map[types.Object]bool{}, bodies: map[types.Object]bool{}, inflated: map[types.Object]bool{},
	}
}

func (s state) clone() state {
	return state{bounded: maps.Clone(s.bounded), raw: maps.Clone(s.raw), bodies: maps.Clone(s.bodies), inflated: maps.Clone(s.inflated)}
}

// meet returns what is known where the ways of several branches come together again.
func meet(ways []state) state {
	all := ways[0]

	for _, way := range ways[1:] {
		maps.DeleteFunc(all.bounded, func(obj types.Object, _ bool) bool { return !way.bounded[obj] })

		for _, from := range []struct{ to, more map[types.Object]bool }{{all.raw, way.raw}, {all.bodies, way.bodies}, {all.inflated, way.inflated}} {
			for obj, is := range from.more {
				from.to[obj] = from.to[obj] || is
			}
		}
	}

	return all
}

// checkBranches walks a statement with branches, each with what is known before it, and reports whether n is one.
func (c *checker) checkBranches(n ast.Node) bool {
	switch n := n.(type) {
	case *ast.IfStmt:
		c.checkEach(n.Init, n.Cond)

		if n.Else != nil {
			c.checkWays(false, []ast.Stmt{n.Body}, []ast.Stmt{n.Else})
		} else {
			c.checkWays(!c.asksBody(n.Cond), []ast.Stmt{n.Body})
		}
	case *ast.ForStmt:
		c.checkEach(n.Init, n.Cond)
		c.checkWays(true, []ast.Stmt{n.Body, n.Post})
	case *ast.RangeStmt:
		c.checkEach(n.X)
		c.checkWays(true, []ast.Stmt{n.Body})
	case *ast.SwitchStmt:
		c.checkEach(n.Init, n.Tag)
		c.checkClauses(n.Body, true)
	case *ast.TypeSwitchStmt:
		c.checkEach(n.Init, n.Assign)
		c.checkClauses(n.Body, true)
	case *ast.SelectStmt:
		c.checkClauses(n.Body, false)
	default:
		return false
	}

	return true
}

func (c *checker) checkEach(nodes ...ast.Node) {
	for _, n := range nodes {
		if n != nil {
			c.check(n)
		}
	}
}

func (c *checker) checkClauses(body *ast.BlockStmt, canSkip bool) {
	ways := make([][]ast.Stmt, 0, len(body.List))

	for _, clause := range body.List {
		switch clause := clause.(type) {
		case *ast.CaseClause:
			for _, e := range clause.List {
				c.check(e)
			}

			canSkip = canSkip && clause.List != nil
			ways = append(ways, clause.Body)
		case *ast.CommClause:
			ways = append(ways, append([]ast.Stmt{clause.Comm}, clause.Body...))
		}
	}

	c.checkWays(canSkip, ways...)
}

// checkWays walks each branch, and leaves c with what is known after them. canSkip says that the code can also run none.
func (c *checker) checkWays(canSkip bool, ways ...[]ast.Stmt) {
	before := c.state

	var after []state
	if canSkip || len(ways) == 0 {
		after = append(after, before.clone())
	}

	for _, way := range ways {
		c.state = before.clone()

		for _, stmt := range way {
			c.checkEach(stmt)
		}

		if !leaves(way) {
			after = append(after, c.state)
		}
	}

	c.state = before
	if len(after) > 0 {
		c.state = meet(after)
	}
}

// leaves reports a branch that ends the function or the round of a loop. A break only leaves the switch.
func leaves(way []ast.Stmt) bool {
	if len(way) == 0 {
		return false
	}

	last, isBranch := way[len(way)-1].(*ast.BranchStmt)

	return (!isBranch || last.Tok == token.CONTINUE) && httpreq.Leaves(way)
}

// asksBody reports r.Body != nil: without a body there is nothing to read.
func (c *checker) asksBody(cond ast.Expr) bool {
	b, ok := ast.Unparen(cond).(*ast.BinaryExpr)

	return ok && b.Op == token.NEQ && requestBodyOwner(c.pass.TypesInfo, b.X) != nil
}
