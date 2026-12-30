package txscope

import (
	"go/ast"
	"go/types"
	"regexp"
	"slices"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// begins are the methods of a handle that start a transaction and return it.
var begins = []string{"Begin", "BeginTx", "BeginTxx", "Beginx", "MustBegin", "MustBeginTx"}

// ends names a function that ends the transaction it gets: rollback(ctx, tx), closeTx(tx). closeOrder(ctx, tx) doesn't.
var ends = regexp.MustCompile(`(?i)commit|rollback|^(?:close|end|finish)(?:db)?(?:tx|transaction)?$`)

// saves names an end that keeps what the transaction did.
var saves = regexp.MustCompile(`(?i)commit`)

// checkBegins holds the code after tx, err := pool.Begin(ctx) to tx, until it ends.
func checkBegins(pass *analysis.Pass, s *httpreq.Scope, named map[types.Object]callback, report reporter) {
	check := func(stmt ast.Stmt, to, from ast.Expr) {
		start, ok := ast.Unparen(from).(*ast.CallExpr)
		if tx := s.Var(to); ok && tx != nil && isBegin(pass.TypesInfo, start, tx) && tx.Parent() != pass.Pkg.Scope() {
			sel, _ := ast.Unparen(start.Fun).(*ast.SelectorExpr)
			to := tx.Parent().End()
			fn := callback{from: stmt.Pos(), to: to, body: s.Decl}
			checkRegion(pass, named, region{
				fn, tx, "between Begin and Commit", "the transaction " + tx.Name(), handlesIn(pass.TypesInfo, fn).source(sel.X),
				func(call *ast.CallExpr) bool { return call.Pos() > to || isOutside(s, stmt, start, tx, call) },
			}, report)
		}
	}

	for n := range ast.Preorder(s.Decl) {
		switch n := n.(type) {
		case *ast.AssignStmt:
			if len(n.Rhs) == 1 {
				check(n, n.Lhs[0], n.Rhs[0])
			}
		case *ast.DeclStmt:
			for _, spec := range valueSpecs(n) {
				if len(spec.Values) == 1 {
					check(n, spec.Names[0], spec.Values[0])
				}
			}
		}
	}
}

// valueSpecs returns the variables of var (…).
func valueSpecs(stmt *ast.DeclStmt) []*ast.ValueSpec {
	var specs []*ast.ValueSpec

	if decl, ok := stmt.Decl.(*ast.GenDecl); ok {
		for _, spec := range decl.Specs {
			if spec, ok := spec.(*ast.ValueSpec); ok {
				specs = append(specs, spec)
			}
		}
	}

	return specs
}

// isBegin reports pool.Begin(ctx), and not tx.Begin(ctx), which sets a savepoint.
func isBegin(info *types.Info, call *ast.CallExpr, tx *types.Var) bool {
	sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr)

	return ok && slices.Contains(begins, sel.Sel.Name) && !isTx(info.TypeOf(sel.X)) &&
		(isTx(tx.Type()) || typeutil.IsNamedOrPtr(tx.Type(), gormPath, "DB"))
}

// isOutside reports whether call can run where tx, which start has begun in stmt, hasn't started, or has ended.
func isOutside(s *httpreq.Scope, stmt ast.Stmt, start *ast.CallExpr, tx *types.Var, call *ast.CallExpr) bool {
	if call.Pos() < stmt.End() || s.Func(call) != s.Func(stmt) || !s.IsBefore(stmt, call) || isDeferred(s, call) {
		return true
	}

	// if err != nil after Begin: there is no transaction.
	if slices.ContainsFunc(s.When(call), func(f httpreq.Fact) bool { return s.Failed(f) == start }) {
		return true
	}

	if s.IsAfter(call, func(end *ast.CallExpr) bool { return stmt.End() < end.Pos() && isEnd(s, end, tx) }) {
		return true
	}

	// if n > 0 { tx.Commit(ctx) }: what goes on after it can't be meant for the transaction. A rollback on one way,
	// if dryRun { tx.Rollback(ctx) }, leaves the other in it.
	for end := range s.Calls {
		if stmt.End() < end.Pos() && end.End() <= call.Pos() && isEnd(s, end, tx) && saves.MatchString(typeutil.UsedIdent(end.Fun).Name) &&
			s.Func(end) == s.Func(stmt) && !isDeferred(s, end) && s.Together(end, call) {
			return true
		}
	}

	return false
}

// isEnd reports tx.Commit(ctx), tx.Rollback(ctx), and a function that gets tx and says that it ends it.
func isEnd(s *httpreq.Scope, call *ast.CallExpr, tx *types.Var) bool {
	name := typeutil.UsedIdent(call.Fun)
	if name == nil {
		return false
	}

	if sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr); ok && s.Var(sel.X) == tx {
		return name.Name == "Commit" || name.Name == "Rollback"
	}

	return ends.MatchString(name.Name) && slices.ContainsFunc(call.Args, func(arg ast.Expr) bool { return s.Var(arg) == tx })
}

// isDeferred reports defer tx.Rollback(ctx), which runs when the function returns.
func isDeferred(s *httpreq.Scope, call *ast.CallExpr) bool {
	for n := range ast.Preorder(s.Decl) {
		if d, ok := n.(*ast.DeferStmt); ok && d.Pos() <= call.Pos() && call.End() <= d.End() {
			return true
		}
	}

	return false
}
