// Package txscope reports database or query calls inside a transaction
// callback closure that use an outer pool, database, or query handle instead
// of the callback's transaction parameter. The handle may be a field, a variable of
// a package, or what a function returns, and GORM's *gorm.DB counts as one. The
// callback may be a function or a method of the package that is passed by its name.
// The same holds between an explicit Begin and its Commit or Rollback, and for a
// helper of the package that runs its query on such a handle: r.debit(ctx) uses r.pool.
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

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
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
		named := namedCallbacks(pass, insp)

		httpreq.Decls(pass, func(s *httpreq.Scope) { checkBegins(pass, s, named, report) })

		insp.WithStack([]ast.Node{(*ast.File)(nil), (*ast.CallExpr)(nil)}, func(n ast.Node, push bool, _ []ast.Node) bool {
			if !push {
				return false
			}

			// A test reads through the pool to see what others see before the commit.
			if f, isFile := n.(*ast.File); isFile {
				return !typeutil.IsGenerated(f) && !typeutil.IsTestFile(pass, f)
			}

			if call, isCall := n.(*ast.CallExpr); isCall {
				checkTxCall(pass, named, call, report)
			}

			return true
		})
	})
}

// callback is a function that a call gets: written in place, or by its name.
// From its parameters on, what it declares is its own. The receiver of a method
// stands before them: s.db is from outside in s.add.
type callback struct {
	from, to token.Pos
	body     ast.Node
	params   *ast.FieldList
}

func callbackOf(fn *ast.FuncType, body *ast.BlockStmt) callback {
	return callback{fn.Params.Pos(), body.End(), body, fn.Params}
}

func (fn callback) encloses(pos token.Pos) bool { return fn.from <= pos && pos <= fn.to }

// namedCallbacks finds the functions and methods of the package, and the
// variables that hold one function: add := func(tx Tx) error { … }.
func namedCallbacks(pass *analysis.Pass, insp *inspector.Inspector) map[types.Object]callback {
	named, info := map[types.Object]callback{}, pass.TypesInfo

	insp.WithStack([]ast.Node{(*ast.File)(nil), (*ast.FuncDecl)(nil), (*ast.AssignStmt)(nil)}, func(n ast.Node, push bool, _ []ast.Node) bool {
		switch n := n.(type) {
		case *ast.File:
			return push && !typeutil.IsGenerated(n) && !typeutil.IsTestFile(pass, n)
		case *ast.FuncDecl:
			if push && n.Body != nil {
				named[info.Defs[n.Name]] = callbackOf(n.Type, n.Body)
			}
		case *ast.AssignStmt:
			if !push || len(n.Lhs) != len(n.Rhs) {
				return push
			}

			for i, to := range n.Lhs {
				id, _ := ast.Unparen(to).(*ast.Ident)
				lit, isFunc := ast.Unparen(n.Rhs[i]).(*ast.FuncLit)

				if id != nil && info.Defs[id] != nil && isFunc {
					named[info.Defs[id]] = callbackOf(lit.Type, lit.Body)
				} else if id != nil {
					delete(named, info.Uses[id]) // It can be another function by now.
				}
			}
		}

		return push
	})

	return named
}

func checkTxCall(pass *analysis.Pass, named map[types.Object]callback, call *ast.CallExpr, report reporter) {
	for _, arg := range call.Args {
		var fn callback

		switch arg := ast.Unparen(arg).(type) {
		case *ast.FuncLit:
			fn = callbackOf(arg.Type, arg.Body)
		case *ast.Ident:
			fn = named[typeutil.Origin(pass.TypesInfo.Uses[arg])]
		case *ast.SelectorExpr:
			fn = named[typeutil.Origin(pass.TypesInfo.Uses[arg.Sel])]
		}

		if fn.body == nil {
			continue
		}

		if txParam := findTxParam(pass.TypesInfo, fn); txParam != nil && (isTx(txParam.Type()) || isTxHelperCall(call)) {
			checkRegion(pass, named, region{fn, txParam, "inside transaction callback", "transaction parameter " + txParam.Name(), nil, nil}, report)
		}
	}
}

// isTx reports a driver's own transaction: whatever calls the callback with
// one, its body runs in it. GORM's has the type of its handle.
func isTx(t types.Type) bool {
	return typeutil.IsNamedOrPtr(t, "database/sql", "Tx") || typeutil.IsNamedOrPtr(t, "github.com/jmoiron/sqlx", "Tx") || typeutil.IsNamedOrPtr(t, "github.com/jackc/pgx/v5", "Tx")
}

func isTxHelperCall(call *ast.CallExpr) bool {
	name := typeutil.UsedIdent(call.Fun) // also in WithTx[int](ctx, db, fn)

	return name != nil && slices.Contains(txHelperNames, strings.ToLower(name.Name))
}

func findTxParam(info *types.Info, fn callback) *types.Var {
	for _, field := range fn.params.List {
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

// region is the code that has to stay on the transaction tx.
type region struct {
	callback

	tx        *types.Var
	where, by string
	// begun is the handle that the transaction was started on, when the code shows it: another one can be another database.
	begun types.Object
	// isOut reports a call that runs outside of the transaction after all. It is nil in a callback.
	isOut func(*ast.CallExpr) bool
}

// isMissed reports a handle from outside that the transaction was started on. sqlc's Queries hold one.
func (r region) isMissed(h handles, handle ast.Expr) bool {
	name := typeutil.TypeName(h.info.TypeOf(handle))

	return h.isOuter(handle) && (r.begun == nil || h.source(handle) == r.begun || name == "Queries" || name == "Querier")
}

func checkRegion(pass *analysis.Pass, named map[types.Object]callback, r region, report reporter) {
	own := handlesIn(pass.TypesInfo, r.callback)
	checkTxBody(pass, r, own, report)
	checkTxArgs(pass, r, own, report)
	checkHelpers(pass, named, r, own, report)
}

// calls visits the calls that have to stay on the transaction.
func (r region) calls(visit func(*ast.CallExpr)) {
	inspectCalls(r.body, func(call *ast.CallExpr) {
		if r.isOut == nil || !r.isOut(call) {
			visit(call)
		}
	})
}

func checkTxBody(pass *analysis.Pass, r region, own handles, report reporter) {
	r.calls(func(call *ast.CallExpr) {
		sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr)
		if !ok {
			return
		}

		methodName := sel.Sel.Name
		// Deriving a tx-bound handle like s.queries.WithTx(tx) or db.New(tx) is safe.
		if methodName == "WithTx" || methodName == "New" {
			return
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

		// If any receiver sub-expression already derived a handle from r.tx
		// (e.g. s.queries.WithTx(tx).CreateUser(ctx, ...)), the call is scoped to tx.
		if typeutil.Uses(pass.TypesInfo, handle, r.tx) {
			return
		}

		// queries.CreateUser(ctx, tx, …) runs on the handle that it gets.
		if slices.ContainsFunc(call.Args, func(arg ast.Expr) bool {
			return typeutil.Uses(pass.TypesInfo, arg, r.tx) && isHandle(pass.TypesInfo.TypeOf(arg))
		}) {
			return
		}

		if r.isMissed(own, handle) && isDBCall(pass.TypesInfo, sel, call) {
			report(at, "call %s %s uses outer %s instead of %s", methodName, r.where, types.ExprString(handle), r.by)
		}
	})
}

// checkTxArgs reports a handle from outside the callback that the callback hands
// to another function. bind(conn, tx) gets the transaction too, and runs on
// that; tx.Where("id IN (?)", db.Model(row)) writes the second query into its own.
func checkTxArgs(pass *analysis.Pass, r region, own handles, report reporter) {
	r.calls(func(call *ast.CallExpr) {
		if typeutil.Uses(pass.TypesInfo, call, r.tx) {
			return
		}

		for _, arg := range call.Args {
			if !pass.TypesInfo.Types[arg].IsType() && r.isMissed(own, arg) && isHandle(pass.TypesInfo.TypeOf(arg)) {
				report(arg.Pos(), "passes outer %s %s instead of %s", types.ExprString(arg), r.where, r.by)
			}
		}
	})
}

// checkHelpers reports r.debit(ctx), when debit runs its query on r.pool. One that
// gets the transaction, or whose receiver was made of it, passes.
func checkHelpers(pass *analysis.Pass, named map[types.Object]callback, r region, own handles, report reporter) {
	r.calls(func(call *ast.CallExpr) {
		if typeutil.Uses(pass.TypesInfo, call, r.tx) {
			return
		}

		if handle := r.strays(named, own, call, map[*types.Func]bool{}); handle != "" {
			report(call.Pos(), "%s runs its query on %s, outside of the transaction %s: give it the transaction as an argument",
				typeutil.UsedIdent(call.Fun).Name, handle, r.tx.Name())
		}
	})
}

// strays returns the handle that a function of this package runs its query on, when
// it is a field of the outer receiver that call has, or a variable of a package.
func (r region) strays(named map[types.Object]callback, from handles, call *ast.CallExpr, seen map[*types.Func]bool) string {
	fn := typeutil.CalleeFunc(from.info, call)

	if fn == nil {
		return ""
	}

	fn = fn.Origin()

	helper, isHere := named[fn]
	if !isHere || seen[fn] {
		return ""
	}

	if sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr); ok && !from.isOuter(sel.X) {
		return ""
	}

	seen[fn] = true
	handle, own := "", handlesIn(from.info, helper)

	inspectCalls(helper.body, func(call *ast.CallExpr) {
		if handle != "" {
			return
		}

		if sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr); ok && r.isMissed(own, sel.X) && isDBCall(from.info, sel, call) {
			handle = types.ExprString(sel.X)

			return
		}

		handle = r.strays(named, own, call, seen)
	})

	return handle
}

// inspectCalls visits the calls that run in the transaction. A goroutine must
// not share its connection, so an outer handle is right after `go`, and in what
// a Go method starts: sync.WaitGroup's and errgroup.Group's.
func inspectCalls(body ast.Node, visit func(*ast.CallExpr)) {
	ast.Inspect(body, func(n ast.Node) bool {
		if _, isGo := n.(*ast.GoStmt); isGo {
			return false
		}

		call, isCall := n.(*ast.CallExpr)
		if !isCall {
			return true
		}

		if sel, isMethod := ast.Unparen(call.Fun).(*ast.SelectorExpr); isMethod && sel.Sel.Name == "Go" {
			return false
		}

		visit(call)

		return true
	})
}

// handles knows where the handles in fn come from. It follows local copies such as
// pool := s.db. A reassignment can switch a variable to the transaction, so it only
// trusts a single definition.
type handles struct {
	info   *types.Info
	fn     callback
	copies map[types.Object]ast.Expr
	reset  map[types.Object]bool
}

func handlesIn(info *types.Info, fn callback) handles {
	h := handles{info, fn, map[types.Object]ast.Expr{}, map[types.Object]bool{}}

	for n := range ast.Preorder(fn.body) {
		if spec, ok := n.(*ast.ValueSpec); ok && len(spec.Names) == len(spec.Values) {
			for i, name := range spec.Names {
				h.copies[info.Defs[name]] = spec.Values[i]
			}
		}

		a, ok := n.(*ast.AssignStmt)
		if !ok {
			continue
		}

		for i, to := range a.Lhs {
			id, ok := ast.Unparen(to).(*ast.Ident)
			if !ok {
				continue
			}

			if obj := info.Defs[id]; obj != nil && len(a.Lhs) == len(a.Rhs) {
				h.copies[obj] = a.Rhs[i]
			} else if obj == nil {
				delete(h.copies, info.Uses[id])
				h.reset[info.Uses[id]] = fn.encloses(a.Pos())
			}
		}
	}

	return h
}

// isOuter reports whether expr starts at something declared outside fn: s.db,
// store.Pool, s.handle(). What a function makes of its arguments can hold the
// transaction, as in handleFrom(ctx); a step of GORM's own db.WithContext(ctx)
// can't.
func (h handles) isOuter(expr ast.Expr) bool {
	for {
		switch e := ast.Unparen(expr).(type) {
		case *ast.SelectorExpr:
			expr = e.X
		case *ast.CallExpr:
			if len(e.Args) > 0 && !typeutil.IsNamedOrPtr(receiverType(h.info, e), gormPath, "DB") {
				return false
			}

			expr = e.Fun
		case *ast.Ident:
			obj := h.info.Uses[e]
			if from := h.copies[obj]; from != nil {
				expr = from
				continue
			}

			return !h.reset[obj] && !h.fn.encloses(obj.Pos())
		default:
			return false
		}
	}
}

// source returns the field, the variable or the method that expr takes its handle
// from: db of s.db, also through a copy and through a step of GORM's.
func (h handles) source(expr ast.Expr) types.Object {
	for {
		switch e := ast.Unparen(expr).(type) {
		case *ast.CallExpr:
			sel, ok := ast.Unparen(e.Fun).(*ast.SelectorExpr)
			if ok && typeutil.IsNamedOrPtr(h.info.TypeOf(sel.X), gormPath, "DB") {
				expr = sel.X
			} else {
				expr = e.Fun
			}
		case *ast.Ident:
			if from := h.copies[h.info.Uses[e]]; from != nil {
				expr = from
				continue
			}

			return h.info.Uses[e]
		case *ast.SelectorExpr:
			return typeutil.Origin(h.info.Uses[e.Sel])
		default:
			return nil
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
