// Package txscope reports database or query calls inside a transaction
// callback closure that use an outer pool, database, or query handle instead
// of the callback's transaction parameter. The handle may be a field, a variable of
// a package, or what a function returns, and GORM's *gorm.DB counts as one.
//
// Using the outer handle inside a transaction silently executes statements
// outside the transaction (and can deadlock when the connection pool is full).
package txscope

import (
	"go/ast"
	"go/token"
	"go/types"
	"slices"
	"strings"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports outer DB/pool/query calls inside transaction callbacks.
var Analyzer = &analysis.Analyzer{
	Name:     "txscope",
	Doc:      "report outer database/pool/query calls inside a transaction callback closure",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

const gormPath = "gorm.io/gorm"

var txHelperNames = []string{
	"tx", "intx", "exectx", "withtx", "transaction", "runintx", "transact",
	"beginfunc", "begintxfunc", "txfunc", "inreadtx", "inwritetx", "withreadtx", "withwritetx",
}

var dbMethodNames = []string{
	"Exec", "ExecContext",
	"Query", "QueryContext",
	"QueryRow", "QueryRowContext",
	"SendBatch", "CopyFrom",
	"Prepare", "PrepareContext",
}

var sqlxMethods = []string{
	"Get", "GetContext", "Select", "SelectContext", "Queryx", "QueryxContext", "QueryRowx", "QueryRowxContext",
	"NamedExec", "NamedExecContext", "NamedQuery", "NamedQueryContext", "PrepareNamed", "PrepareNamedContext",
	"Preparex", "PreparexContext", "MustExec", "MustExecContext",
}

// gormRuns are the methods of GORM's DB that send a query. The others only write one.
var gormRuns = []string{
	"Begin", "Count", "Create", "CreateInBatches", "Delete", "Exec", "Find", "FindInBatches", "First", "FirstOrCreate",
	"FirstOrInit", "Last", "Pluck", "Row", "Rows", "Save", "Scan", "Take", "Transaction", "Update", "UpdateColumn",
	"UpdateColumns", "Updates",
}

// reporter reports a place once: a transaction in a transaction has two callbacks around it.
type reporter func(pos token.Pos, format string, args ...any)

func run(pass *analysis.Pass) (any, error) {
	seen := map[token.Pos]bool{}
	report := func(pos token.Pos, format string, args ...any) {
		if !seen[pos] {
			seen[pos] = true
			pass.Reportf(pos, format, args...)
		}
	}

	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		insp.WithStack([]ast.Node{(*ast.File)(nil), (*ast.CallExpr)(nil)}, func(n ast.Node, push bool, _ []ast.Node) bool {
			if !push {
				return false
			}

			// A test reads through the pool to see what others see before the commit.
			if f, isFile := n.(*ast.File); isFile {
				return !typeutil.IsGenerated(f) && !typeutil.IsTestFile(pass, f)
			}

			if call, isCall := n.(*ast.CallExpr); isCall {
				checkTxCall(pass, call, report)
			}

			return true
		})
	})
}

func checkTxCall(pass *analysis.Pass, call *ast.CallExpr, report reporter) {
	for _, arg := range call.Args {
		fnLit, ok := ast.Unparen(arg).(*ast.FuncLit)
		if !ok || fnLit.Body == nil {
			continue
		}

		if txParam := findTxParam(pass.TypesInfo, fnLit); txParam != nil && (isTx(txParam.Type()) || isTxHelperCall(call)) {
			outer := outerHandles(pass.TypesInfo, fnLit)
			checkTxBody(pass, fnLit, txParam, outer, report)
			checkTxArgs(pass, fnLit, txParam, outer, report)
		}
	}
}

// isTx reports a driver's own transaction: whatever calls the callback with
// one, its body runs in it. GORM's has the type of its handle.
func isTx(t types.Type) bool {
	return typeutil.IsNamedOrPtr(t, "database/sql", "Tx") || typeutil.IsNamedOrPtr(t, "github.com/jmoiron/sqlx", "Tx") || typeutil.IsNamedOrPtr(t, "github.com/jackc/pgx/v5", "Tx")
}

func isTxHelperCall(call *ast.CallExpr) bool {
	var name string

	switch fn := ast.Unparen(call.Fun).(type) {
	case *ast.Ident:
		name = fn.Name
	case *ast.SelectorExpr:
		name = fn.Sel.Name
	default:
		return false
	}

	return slices.Contains(txHelperNames, strings.ToLower(name))
}

func findTxParam(info *types.Info, fn *ast.FuncLit) *types.Var {
	for _, field := range fn.Type.Params.List {
		t := info.TypeOf(field.Type)
		if typeutil.IsNamedType(t, "context", "Context") {
			continue // ctx ends in "tx" too
		}

		typeMatch := looksLikeTxType(t)

		for _, id := range field.Names {
			lower := strings.ToLower(id.Name)
			nameMatch := lower == "tx" || strings.HasSuffix(lower, "tx") || lower == "q" || lower == "queries"

			if nameMatch || typeMatch {
				if v, ok := info.Defs[id].(*types.Var); ok {
					return v
				}
			}
		}
	}

	return nil
}

func looksLikeTxType(t types.Type) bool {
	name := typeutil.TypeName(t)

	return strings.Contains(name, "Tx") || strings.Contains(name, "Queries") ||
		strings.Contains(name, "Querier") || name == "DBTX"
}

func checkTxBody(pass *analysis.Pass, fn *ast.FuncLit, txParam *types.Var, outer func(ast.Expr) bool, report reporter) {
	inspectCalls(fn.Body, func(call *ast.CallExpr) bool {
		sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr)
		if !ok {
			return true
		}

		methodName := sel.Sel.Name
		// Deriving a tx-bound handle like s.queries.WithTx(tx) or db.New(tx) is safe.
		if methodName == "WithTx" || methodName == "New" {
			return true
		}

		handle, at := sel.X, call.Pos()
		if isSqlxFunc(pass.TypesInfo, call) {
			// sqlx.Get(q, &n, …) and sqlx.GetContext(ctx, q, &n, …) run on q.
			handle = call.Args[0]
			if hasContextFirstArg(pass.TypesInfo, call) {
				handle = call.Args[1]
			}

			at = handle.Pos()
		}

		// If any receiver sub-expression already derived a handle from txParam
		// (e.g. s.queries.WithTx(tx).CreateUser(ctx, ...)), the call is scoped to tx.
		if typeutil.Uses(pass.TypesInfo, handle, txParam) {
			return true
		}

		// queries.CreateUser(ctx, tx, …) runs on the handle that it gets.
		if slices.ContainsFunc(call.Args, func(arg ast.Expr) bool {
			return typeutil.Uses(pass.TypesInfo, arg, txParam) && isHandle(pass.TypesInfo.TypeOf(arg))
		}) {
			return true
		}

		if outer(handle) && isDBCall(pass.TypesInfo, sel, call) {
			report(at, "call %s inside transaction callback uses outer %s instead of transaction parameter %s",
				methodName, types.ExprString(handle), txParam.Name())
		}

		return true
	})
}

// checkTxArgs reports a handle from outside the callback that the callback hands
// to another function. bind(conn, tx) gets the transaction too, and runs on
// that; tx.Where("id IN (?)", db.Model(row)) writes the second query into its own.
func checkTxArgs(pass *analysis.Pass, fn *ast.FuncLit, txParam *types.Var, outer func(ast.Expr) bool, report reporter) {
	inspectCalls(fn.Body, func(call *ast.CallExpr) bool {
		if typeutil.Uses(pass.TypesInfo, call, txParam) {
			return true
		}

		for _, arg := range call.Args {
			if !pass.TypesInfo.Types[arg].IsType() && outer(arg) && isHandle(pass.TypesInfo.TypeOf(arg)) {
				report(arg.Pos(), "passes outer %s inside transaction callback instead of transaction parameter %s", types.ExprString(arg), txParam.Name())
			}
		}

		return true
	})
}

// inspectCalls visits the calls that run in the transaction. A goroutine must
// not share its connection, so an outer handle is right after `go`, and in what
// a Go method starts: sync.WaitGroup's and errgroup.Group's.
func inspectCalls(body ast.Node, visit func(*ast.CallExpr) bool) {
	ast.Inspect(body, func(n ast.Node) bool {
		if _, isGo := n.(*ast.GoStmt); isGo {
			return false
		}

		call, isCall := n.(*ast.CallExpr)
		if !isCall {
			return true
		}

		sel, isMethod := ast.Unparen(call.Fun).(*ast.SelectorExpr)

		return (!isMethod || sel.Sel.Name != "Go") && visit(call)
	})
}

// outerHandles follows local copies such as pool := s.db. A reassignment
// can switch the copy to the transaction, so only trust a single definition.
func outerHandles(info *types.Info, fn *ast.FuncLit) func(ast.Expr) bool {
	copies := map[types.Object]ast.Expr{}
	for n := range ast.Preorder(fn.Body) {
		a, ok := n.(*ast.AssignStmt)
		if !ok {
			continue
		}
		for i, to := range a.Lhs {
			if id, ok := ast.Unparen(to).(*ast.Ident); ok {
				if obj := info.Defs[id]; obj != nil && len(a.Lhs) == len(a.Rhs) {
					copies[obj] = a.Rhs[i]
				} else {
					delete(copies, info.Uses[id])
				}
			}
		}
	}
	return func(e ast.Expr) bool { return isOuter(info, fn, copies, e) }
}

// isOuter reports whether expr starts at something declared outside fn: s.db,
// store.Pool, s.handle(). What a function makes of its arguments can hold the
// transaction, as in handleFrom(ctx); a step of GORM's own db.WithContext(ctx)
// can't.
func isOuter(info *types.Info, fn *ast.FuncLit, copies map[types.Object]ast.Expr, expr ast.Expr) bool {
	for {
		switch e := ast.Unparen(expr).(type) {
		case *ast.SelectorExpr:
			expr = e.X
		case *ast.CallExpr:
			if len(e.Args) > 0 && !typeutil.IsNamedOrPtr(receiverType(info, e), gormPath, "DB") {
				return false
			}

			expr = e.Fun
		case *ast.Ident:
			obj := info.Uses[e]
			if from := copies[obj]; from != nil {
				expr = from
				continue
			}

			return obj.Pos() < fn.Pos() || obj.Pos() > fn.End()
		default:
			return false
		}
	}
}

func receiverType(info *types.Info, call *ast.CallExpr) types.Type {
	if sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr); ok {
		return info.TypeOf(sel.X)
	}

	return nil
}

// isSqlxQuery reports a method or a function of sqlx that runs a query.
func isSqlxQuery(fn *types.Func) bool {
	return fn != nil && fn.Pkg() != nil && fn.Pkg().Path() == "github.com/jmoiron/sqlx" && slices.Contains(sqlxMethods, fn.Name())
}

// isSqlxFunc reports the ones that get their handle as an argument. sqlx.Get(both()) shows none.
func isSqlxFunc(info *types.Info, call *ast.CallExpr) bool {
	fn := typeutil.CalleeFunc(info, call)

	return isSqlxQuery(fn) && fn.Signature().Recv() == nil && len(call.Args) > 1
}

func isDBCall(info *types.Info, sel *ast.SelectorExpr, call *ast.CallExpr) bool {
	if isSqlxQuery(typeutil.CalleeFunc(info, call)) {
		return true
	}
	// Standard DB execution methods (Exec, Query, QueryRow, SendBatch, etc.).
	if slices.Contains(dbMethodNames, sel.Sel.Name) && hasDBMethodSet(info.TypeOf(sel.X)) {
		return true
	}

	// Generated query-object method calls like s.queries.CreateUser(ctx, ...):
	// a DB handle or sqlc's Queries/Querier type, and a context.Context first argument.
	return hasContextFirstArg(info, call) && isHandle(info.TypeOf(sel.X)) ||
		slices.Contains(gormRuns, sel.Sel.Name) && typeutil.IsNamedOrPtr(info.TypeOf(sel.X), gormPath, "DB")
}

// hasDBMethodSet reports whether t runs SQL: an Exec or Query method that
// takes a context or the query text first (url.URL's Query takes neither).
func hasDBMethodSet(t types.Type) bool {
	mset := types.NewMethodSet(t)
	if mset.Len() == 0 {
		mset = types.NewMethodSet(types.NewPointer(t))
	}

	for name := range slices.Values([]string{"Exec", "ExecContext", "Query", "QueryContext", "QueryRow", "QueryRowContext"}) {
		sel := mset.Lookup(nil, name)
		if sel == nil {
			continue
		}

		sig, ok := sel.Type().(*types.Signature)
		if !ok || sig.Params().Len() == 0 {
			continue
		}

		first := sig.Params().At(0).Type()
		if typeutil.IsNamedType(first, "context", "Context") || types.Identical(first, types.Typ[types.String]) {
			return true
		}
	}

	return false
}

// isHandle reports what runs queries: a database, a transaction, sqlc's
// Queries or GORM's DB.
func isHandle(t types.Type) bool {
	name := typeutil.TypeName(t)

	return hasDBMethodSet(t) || name == "Queries" || name == "Querier" || typeutil.IsNamedOrPtr(t, gormPath, "DB")
}

func hasContextFirstArg(info *types.Info, call *ast.CallExpr) bool {
	return len(call.Args) > 0 && typeutil.IsNamedType(info.TypeOf(call.Args[0]), "context", "Context")
}
