// Package txscope reports database or query calls inside a transaction
// callback closure that use an outer pool, database, or query handle instead
// of the callback's transaction parameter.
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

var txHelperNames = []string{
	"tx", "intx", "withtx", "transaction", "runintx", "transact",
	"beginfunc", "begintxfunc", "txfunc", "inreadtx", "inwritetx", "withreadtx", "withwritetx",
}

var dbMethodNames = []string{
	"Exec", "ExecContext",
	"Query", "QueryContext",
	"QueryRow", "QueryRowContext",
	"SendBatch", "CopyFrom",
	"Prepare", "PrepareContext",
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
			checkTxBody(pass, fnLit, txParam, report)
			checkTxArgs(pass, fnLit, txParam, report)
		}
	}
}

// isTx reports a driver's own transaction: whatever calls the callback with
// one, its body runs in it.
func isTx(t types.Type) bool {
	return typeutil.IsNamedOrPtr(t, "database/sql", "Tx") || typeutil.IsNamedOrPtr(t, "github.com/jackc/pgx/v5", "Tx")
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
	if fn.Type == nil || fn.Type.Params == nil {
		return nil
	}

	for _, field := range fn.Type.Params.List {
		t := info.TypeOf(field.Type)
		if typeutil.IsNamedType(t, "context", "Context") {
			continue // ctx ends in "tx" too
		}

		typeMatch := looksLikeTxType(t)

		for _, id := range field.Names {
			if id.Name == "_" {
				continue
			}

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
	if t == nil {
		return false
	}

	if ptr, ok := types.Unalias(t).(*types.Pointer); ok {
		t = ptr.Elem()
	}

	named, ok := types.Unalias(t).(*types.Named)
	if !ok || named.Obj() == nil {
		return false
	}

	name := named.Obj().Name()

	return strings.Contains(name, "Tx") || strings.Contains(name, "Queries") ||
		strings.Contains(name, "Querier") || name == "DBTX"
}

func checkTxBody(pass *analysis.Pass, fn *ast.FuncLit, txParam *types.Var, report reporter) {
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

		// If any receiver sub-expression already derived a handle from txParam
		// (e.g. s.queries.WithTx(tx).CreateUser(ctx, ...)), the call is scoped to tx.
		if exprUsesObj(pass.TypesInfo, sel.X, txParam) {
			return true
		}

		rootObj, rootName := rootOuterObject(pass.TypesInfo, fn, sel.X)
		if rootObj == nil {
			return true
		}

		if isOuterDBCall(pass.TypesInfo, sel, call) {
			report(call.Pos(), "call %s inside transaction callback uses outer %s instead of transaction parameter %s",
				methodName, rootName, txParam.Name())
		}

		return true
	})
}

// checkTxArgs reports a handle from outside the callback that the callback hands
// to another function. bind(conn, tx) gets the transaction too, and runs on
// that.
func checkTxArgs(pass *analysis.Pass, fn *ast.FuncLit, txParam *types.Var, report reporter) {
	inspectCalls(fn.Body, func(call *ast.CallExpr) bool {
		if slices.ContainsFunc(call.Args, func(arg ast.Expr) bool { return exprUsesObj(pass.TypesInfo, arg, txParam) }) {
			return true
		}

		for _, arg := range call.Args {
			obj, name := rootOuterObject(pass.TypesInfo, fn, arg)
			if obj != nil && looksLikeDBReceiver(pass.TypesInfo.TypeOf(arg)) {
				report(arg.Pos(), "passes outer %s inside transaction callback instead of transaction parameter %s", name, txParam.Name())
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

func exprUsesObj(info *types.Info, expr ast.Expr, target types.Object) bool {
	found := false

	ast.Inspect(expr, func(n ast.Node) bool {
		if found {
			return false
		}

		if id, ok := n.(*ast.Ident); ok && info.Uses[id] == target {
			found = true

			return false
		}

		return true
	})

	return found
}

// rootOuterObject returns the root identifier's object and printable receiver name
// if expr starts at a variable/receiver declared outside fn.
func rootOuterObject(info *types.Info, fn *ast.FuncLit, expr ast.Expr) (types.Object, string) {
	cur := ast.Unparen(expr)
	for {
		switch e := cur.(type) {
		case *ast.SelectorExpr:
			cur = ast.Unparen(e.X)
		case *ast.Ident:
			obj := info.Uses[e]
			if obj == nil || obj.Pos() >= fn.Pos() && obj.Pos() <= fn.End() {
				return nil, ""
			}

			// Package names are not outer variables (e.g. db.New(tx)).
			if _, isPkg := obj.(*types.PkgName); isPkg {
				return nil, ""
			}

			return obj, exprSummary(expr)
		default:
			return nil, ""
		}
	}
}

func exprSummary(expr ast.Expr) string {
	switch e := ast.Unparen(expr).(type) {
	case *ast.Ident:
		return e.Name
	case *ast.SelectorExpr:
		return exprSummary(e.X) + "." + e.Sel.Name
	default:
		return "outer handle"
	}
}

func isOuterDBCall(info *types.Info, sel *ast.SelectorExpr, call *ast.CallExpr) bool {
	// Standard DB execution methods (Exec, Query, QueryRow, SendBatch, etc.).
	if slices.Contains(dbMethodNames, sel.Sel.Name) && hasDBMethodSet(info.TypeOf(sel.X)) {
		return true
	}

	// Generated query-object method calls like s.queries.CreateUser(ctx, ...):
	// a DB handle or sqlc's Queries/Querier type, and a context.Context first argument.
	if hasContextFirstArg(info, call) && looksLikeDBReceiver(info.TypeOf(sel.X)) {
		return true
	}

	return false
}

// hasDBMethodSet reports whether t runs SQL: an Exec or Query method that
// takes a context or the query text first (url.URL's Query takes neither).
func hasDBMethodSet(t types.Type) bool {
	if t == nil {
		return false
	}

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

func looksLikeDBReceiver(t types.Type) bool {
	if t == nil {
		return false
	}

	if hasDBMethodSet(t) {
		return true
	}

	if ptr, ok := types.Unalias(t).(*types.Pointer); ok {
		t = ptr.Elem()
	}

	named, ok := types.Unalias(t).(*types.Named)

	return ok && named.Obj() != nil && (named.Obj().Name() == "Queries" || named.Obj().Name() == "Querier")
}

func hasContextFirstArg(info *types.Info, call *ast.CallExpr) bool {
	if len(call.Args) == 0 {
		return false
	}

	return typeutil.IsNamedType(info.TypeOf(call.Args[0]), "context", "Context")
}
