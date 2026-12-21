// Package franzgo reports franz-go (github.com/twmb/franz-go/pkg/kgo, the
// kit's Kafka pick) calls that lose records or hang the client. Facts are from
// franz-go v1.22.4:
//
//  1. Produce or TryProduce with a nil promise: the client swaps in a no-op
//     promise (pkg/kgo/producer.go:621-623), so a failed record is never seen.
//  2. A ProduceSync result that is dropped: its errors live in the results
//     (ProduceResults.FirstErr, producer.go:372).
//  3. Fetches from PollFetches or PollRecords whose errors are never read. A
//     closed client or a canceled context comes back as an injected fetch
//     error (consumer.go:534-537), so an unchecked poll loop spins.
//  4. CommitRecords before a loop over the same records in the same block: a
//     crash in between loses the records.
//  5. Close, CloseAllowingRebalance, LeaveGroup or LeaveGroupContext with a
//     context inside an OnPartitionsAssigned, Revoked or Lost callback: "a
//     permanent deadlock" (config.go:2245-2250). A Flush, ProduceSync or
//     Produce inside a produce promise "can deadlock the client"
//     (producer.go:561-566). Work started with go is skipped: the docs name a
//     goroutine as the safe form.
//
// Test files are skipped.
package franzgo

import (
	"go/ast"
	"go/types"
	"slices"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

const kgo = "github.com/twmb/franz-go/pkg/kgo"

// Analyzer reports franz-go calls that drop errors or deadlock the client.
var Analyzer = &analysis.Analyzer{
	Name:     "franzgo",
	Doc:      "report franz-go produce errors that are dropped, fetch errors never read, commits before the records are applied, and callbacks that deadlock the client",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		nodes := []ast.Node{(*ast.File)(nil), (*ast.CallExpr)(nil), (*ast.BlockStmt)(nil)}

		insp.WithStack(nodes, func(n ast.Node, push bool, stack []ast.Node) bool {
			if !push {
				return false
			}

			switch n := n.(type) {
			case *ast.File:
				return !typeutil.IsGenerated(n) && !typeutil.IsTestFile(pass, n)
			case *ast.BlockStmt:
				checkCommitOrder(pass, n)
			case *ast.CallExpr:
				checkCall(pass, n, stack)
			}

			return true
		})
	})
}

func clientMethod(fn *types.Func, names ...string) bool {
	return slices.ContainsFunc(names, func(name string) bool { return typeutil.IsMethod(fn, kgo, "Client", name) })
}

func checkCall(pass *analysis.Pass, call *ast.CallExpr, stack []ast.Node) {
	fn := typeutil.CalleeFunc(pass.TypesInfo, call)

	switch {
	case clientMethod(fn, "Produce", "TryProduce"):
		if len(call.Args) == 3 && pass.TypesInfo.Types[call.Args[2]].IsNil() {
			pass.Reportf(call.Args[2].Pos(), "%s with a nil promise drops the produce error: pass a promise that handles it, "+
				"or use ProduceSync(...).FirstErr()", fn.Name())
		}

		if len(call.Args) == 3 {
			checkPromise(pass, call.Args[2])
		}
	case clientMethod(fn, "ProduceSync"):
		if dropped(call, stack) {
			pass.Reportf(call.Pos(), "the ProduceSync result holds the produce errors: check ProduceSync(...).FirstErr()")
		}
	case clientMethod(fn, "PollFetches", "PollRecords"):
		checkFetches(pass, call, stack)
	case typeutil.IsFunc(fn, kgo, "OnPartitionsAssigned") || typeutil.IsFunc(fn, kgo, "OnPartitionsRevoked") ||
		typeutil.IsFunc(fn, kgo, "OnPartitionsLost"):
		if len(call.Args) == 1 {
			checkGroupCallback(pass, call.Args[0])
		}
	}
}

// dropped says whether the call's result goes nowhere: a statement of its
// own, or an assignment to _.
func dropped(call *ast.CallExpr, stack []ast.Node) bool {
	if len(stack) < 2 {
		return false
	}

	switch parent := stack[len(stack)-2].(type) {
	case *ast.ExprStmt:
		return true
	case *ast.AssignStmt:
		if len(parent.Lhs) != 1 || len(parent.Rhs) != 1 || parent.Rhs[0] != call {
			return false
		}

		id, ok := parent.Lhs[0].(*ast.Ident)

		return ok && id.Name == "_"
	}

	return false
}

// errorReaders are the Fetches methods that read the fetch errors, or hand
// out the partitions that hold them.
var errorReaders = []string{"Err", "Err0", "Errors", "EachError", "IsClientClosed", "EachPartition", "EachTopic"}

// checkFetches reports a poll whose Fetches never has an error read: a
// method called on the call itself, or a variable that holds it and is used
// only as a method receiver in the enclosing function.
func checkFetches(pass *analysis.Pass, call *ast.CallExpr, stack []ast.Node) {
	const message = "fetch errors are never read: check Err() on the Fetches before the records " +
		"(a closed client or a canceled context comes back as a fetch error, so the loop never stops)"

	parent := stack[len(stack)-2]
	if sel, ok := parent.(*ast.SelectorExpr); ok {
		if !slices.Contains(errorReaders, sel.Sel.Name) {
			pass.Reportf(call.Pos(), message)
		}

		return
	}

	assign, ok := parent.(*ast.AssignStmt)
	if !ok || len(assign.Lhs) != 1 || len(assign.Rhs) != 1 {
		return
	}

	id, ok := assign.Lhs[0].(*ast.Ident)
	if !ok {
		return
	}

	fetches := pass.TypesInfo.ObjectOf(id)
	body := enclosingBody(stack)

	if fetches != nil && body != nil && !errorsRead(pass.TypesInfo, body, fetches) {
		pass.Reportf(id.Pos(), message)
	}
}

// errorsRead says whether body reads the errors of fetches, or hands fetches
// on to code that may: any use that is not a method call on it counts.
func errorsRead(info *types.Info, body ast.Node, fetches types.Object) bool {
	read := false
	receivers := map[*ast.Ident]bool{}

	ast.Inspect(body, func(n ast.Node) bool {
		if sel, ok := n.(*ast.SelectorExpr); ok {
			if id, ok := sel.X.(*ast.Ident); ok && info.Uses[id] == fetches {
				receivers[id] = true
				read = read || slices.Contains(errorReaders, sel.Sel.Name)
			}
		}

		return !read
	})

	if read {
		return true
	}

	ast.Inspect(body, func(n ast.Node) bool {
		if id, ok := n.(*ast.Ident); ok && info.Uses[id] == fetches && !receivers[id] {
			read = true
		}

		return !read
	})

	return read
}

func enclosingBody(stack []ast.Node) ast.Node {
	for _, n := range slices.Backward(stack) {
		switch n := n.(type) {
		case *ast.FuncDecl:
			return n.Body
		case *ast.FuncLit:
			return n.Body
		}
	}

	return nil
}

// checkCommitOrder reports CommitRecords(ctx, rs...) followed, in the same
// block, by a range over rs.
func checkCommitOrder(pass *analysis.Pass, block *ast.BlockStmt) {
	for i, stmt := range block.List {
		records, commit := committed(pass.TypesInfo, stmt)
		if records == nil {
			continue
		}

		for _, later := range block.List[i+1:] {
			loop, ok := later.(*ast.RangeStmt)
			if !ok {
				continue
			}

			if id, ok := ast.Unparen(loop.X).(*ast.Ident); ok && pass.TypesInfo.Uses[id] == records {
				pass.Reportf(commit.Pos(), "offsets committed before the records are applied: a crash in between loses them; "+
					"commit after the loop that applies them")

				break
			}
		}
	}
}

// committed returns the records variable a statement commits with
// CommitRecords(ctx, rs...), and the call.
func committed(info *types.Info, stmt ast.Stmt) (types.Object, *ast.CallExpr) {
	var (
		records types.Object
		commit  *ast.CallExpr
	)

	ast.Inspect(stmt, func(n ast.Node) bool {
		if _, isLit := n.(*ast.FuncLit); isLit || records != nil {
			return false
		}

		call, ok := n.(*ast.CallExpr)
		if !ok || !clientMethod(typeutil.CalleeFunc(info, call), "CommitRecords") || !call.Ellipsis.IsValid() || len(call.Args) != 2 {
			return true
		}

		if id, ok := ast.Unparen(call.Args[1]).(*ast.Ident); ok {
			records, commit = info.Uses[id], call
		}

		return false
	})

	return records, commit
}

// checkGroupCallback reports a partition callback that closes the client or
// leaves the group and waits for it.
func checkGroupCallback(pass *analysis.Pass, arg ast.Expr) {
	lit, ok := ast.Unparen(arg).(*ast.FuncLit)
	if !ok {
		return
	}

	synchronousCalls(lit.Body, func(call *ast.CallExpr) {
		fn := typeutil.CalleeFunc(pass.TypesInfo, call)

		leavesWithContext := clientMethod(fn, "LeaveGroupContext") && len(call.Args) == 1 && !pass.TypesInfo.Types[call.Args[0]].IsNil()
		if clientMethod(fn, "Close", "CloseAllowingRebalance", "LeaveGroup") || leavesWithContext {
			pass.Reportf(call.Pos(), "%s inside a partition callback deadlocks the client: the group loop waits for the callback "+
				"to return; leave or close from another goroutine: go cl.LeaveGroup()", fn.Name())
		}
	})
}

// checkPromise reports a promise that blocks on the client.
func checkPromise(pass *analysis.Pass, arg ast.Expr) {
	lit, ok := ast.Unparen(arg).(*ast.FuncLit)
	if !ok {
		return
	}

	synchronousCalls(lit.Body, func(call *ast.CallExpr) {
		if fn := typeutil.CalleeFunc(pass.TypesInfo, call); clientMethod(fn, "Flush", "ProduceSync", "Produce") {
			pass.Reportf(call.Pos(), "%s inside a produce promise can deadlock the client: promises run one at a time and "+
				"this waits on later ones; do it from a goroutine", fn.Name())
		}
	})
}

// synchronousCalls calls fn for each call in body that runs before body
// returns: calls under a go statement or in a nested function are left out.
func synchronousCalls(body *ast.BlockStmt, fn func(*ast.CallExpr)) {
	ast.Inspect(body, func(n ast.Node) bool {
		switch n := n.(type) {
		case *ast.GoStmt, *ast.FuncLit:
			return false
		case *ast.CallExpr:
			fn(n)
		}

		return true
	})
}
