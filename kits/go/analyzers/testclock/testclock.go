// Package testclock reports wall-clock waits in unit tests (*_test.go) outside
// testing/synctest bubbles.
//
// forbidigo catches time.Sleep in tests, but agents routinely disguise sleeps
// as <-time.After(...), <-time.NewTimer(...).C, the same through a variable of
// the test, a loop over time.NewTicker(...).C or time.Tick(...). A wait in a
// loop that ends early when a condition holds is not reported, and neither is a
// ticker in a variable: on public code it polls a real database or process,
// which synctest can't drive. Nor is a wait of 10 minutes or more: go test has
// killed the test by then, so it is a process that hangs on purpose.
// Integration and end-to-end tests are skipped: files marked with
// //go:build integration or e2e (or a tag built on one, integration_tests), files named *_integration_test.go or
// *_e2e_test.go, and packages with a folder named integration or e2e below
// the module root (caddytest/integration, test/e2e/apps).
package testclock

import (
	"go/ast"
	"go/constant"
	"go/token"
	"go/types"
	"slices"
	"strings"
	"time"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports wall-clock sleep/ticker disguises in unit test files.
var Analyzer = &analysis.Analyzer{
	Name:     "testclock",
	Doc:      "report bare <-time.After and time.Tick in unit tests outside testing/synctest",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		nodes := []ast.Node{
			(*ast.File)(nil),
			(*ast.CallExpr)(nil),
			(*ast.RangeStmt)(nil),
			(*ast.UnaryExpr)(nil),
		}

		insp.WithStack(nodes, func(n ast.Node, push bool, stack []ast.Node) bool {
			if !push {
				return false
			}

			switch n := n.(type) {
			case *ast.File:
				return isUnitTestFile(pass, n)
			case *ast.CallExpr:
				if typeutil.IsFunc(typeutil.CalleeFunc(pass.TypesInfo, n), "time", "Tick") && !inSynctest(pass, stack) {
					pass.Reportf(n.Pos(), "time.Tick uses wall-clock time in unit tests; use testing/synctest or a fake clock")
				}
			case *ast.UnaryExpr:
				if n.Op == token.ARROW {
					checkReceive(pass, n, stack)
				}
			case *ast.RangeStmt:
				checkRange(pass, n, stack)
			}

			return true
		})
	})
}

func isUnitTestFile(pass *analysis.Pass, f *ast.File) bool {
	if typeutil.IsGenerated(f) || !typeutil.IsTestFile(pass, f) {
		return false
	}

	name := pass.Fset.Position(f.Pos()).Filename
	if strings.HasSuffix(name, "_integration_test.go") || strings.HasSuffix(name, "_e2e_test.go") {
		return false
	}

	if typeutil.HasBuildTag(f, "integration", "e2e") {
		return false
	}

	// An external test package's path ends in _test; its folder does not.
	path := strings.TrimSuffix(pass.Pkg.Path(), "_test")

	// Only folders inside the module count: a module named example.com/e2e
	// holds unit tests too.
	if pass.Module != nil && pass.Module.Path != "" {
		path = strings.TrimPrefix(strings.TrimPrefix(path, pass.Module.Path), "/")
	}

	return !slices.ContainsFunc(strings.Split(path, "/"), func(folder string) bool {
		return folder == "integration" || folder == "e2e"
	})
}

// checkReceive reports <-time.After(d) and <-time.NewTimer(d).C, also through a variable.
func checkReceive(pass *analysis.Pass, receive *ast.UnaryExpr, stack []ast.Node) {
	info := pass.TypesInfo

	call, wait := waitOf(info, receive.X, stack[1])
	if call == nil || isGuard(stack) || isDrain(info, stack) || inSynctest(pass, stack) || outlivesTest(info, call) || pausesPolling(info, stack) {
		return
	}

	pass.Reportf(receive.X.Pos(), "bare <-%s is a wall-clock sleep in unit tests; use testing/synctest or synchronization", wait)
}

// checkRange reports a loop over time.NewTicker(d).C that ends after a number of turns.
func checkRange(pass *analysis.Pass, loop *ast.RangeStmt, stack []ast.Node) {
	call, wait := waitOf(pass.TypesInfo, loop.X, nil)
	if call == nil || inSynctest(pass, stack) || !endsByCount(pass.TypesInfo, stack) {
		return
	}

	pass.Reportf(loop.X.Pos(), "a range over %s is a wall-clock sleep in unit tests; use testing/synctest or synchronization", wait)
}

// waitOf returns the call of package time that the channel ch comes from, and how it
// reads: time.After, time.NewTimer(...).C. A variable counts when fn gives it one
// value and that is no ticker.
func waitOf(info *types.Info, ch ast.Expr, fn ast.Node) (call *ast.CallExpr, wait string) {
	ch = ast.Unparen(ch)

	made, isField := ch, false
	if sel, ok := ch.(*ast.SelectorExpr); ok && sel.Sel.Name == "C" {
		made, isField = ast.Unparen(sel.X), true
	}

	id, isVar := made.(*ast.Ident)
	if isVar {
		made = onlyValue(info, info.Uses[id], fn)
	}

	call, _ = made.(*ast.CallExpr)

	switch callee := typeutil.CalleeFunc(info, call); {
	case !isField && typeutil.IsFunc(callee, "time", "After"):
		return call, "time.After"
	case isField && (typeutil.IsFunc(callee, "time", "NewTimer") || !isVar && typeutil.IsFunc(callee, "time", "NewTicker")):
		return call, "time." + callee.Name() + "(...).C"
	}

	return nil, ""
}

// onlyValue returns the one value that fn gives to v, or nil.
func onlyValue(info *types.Info, v types.Object, fn ast.Node) ast.Expr {
	var given []ast.Expr

	give := func(name, value ast.Expr) {
		if id, ok := name.(*ast.Ident); ok && v != nil && info.ObjectOf(id) == v {
			given = append(given, ast.Unparen(value))
		}
	}

	if fn == nil {
		return nil
	}

	for n := range ast.Preorder(fn) {
		switch n := n.(type) {
		case *ast.AssignStmt:
			for i, name := range n.Lhs {
				give(name, n.Rhs[min(i, len(n.Rhs)-1)])
			}
		case *ast.ValueSpec:
			for i, name := range n.Names {
				if len(n.Values) > 0 {
					give(name, n.Values[min(i, len(n.Values)-1)])
				}
			}
		}
	}

	if len(given) != 1 {
		return nil
	}

	return given[0]
}

// outlivesTest reports a constant wait as long as go test lets a test run: its
// -timeout is 10 minutes unless the command says otherwise.
func outlivesTest(info *types.Info, call *ast.CallExpr) bool {
	value := info.Types[call.Args[0]].Value
	if value == nil {
		return false
	}

	wait, exact := constant.Int64Val(constant.ToInt(value))

	return exact && time.Duration(wait) >= 10*time.Minute
}

// isGuard reports whether the receive at the end of stack is a select's case
// (CommClause), which is a timeout. out <- <-time.After(d) is none, since a
// select waits for what it sends first.
func isGuard(stack []ast.Node) bool {
	at := len(stack) - 2
	for isParen(stack[at]) {
		at--
	}

	guard, ok := stack[at-1].(*ast.CommClause)
	_, isSend := stack[at].(*ast.SendStmt)

	return ok && guard.Comm == stack[at] && !isSend
}

// isDrain reports if !timer.Stop() { <-timer.C }: the time has passed already.
func isDrain(info *types.Info, stack []ast.Node) bool {
	return slices.ContainsFunc(stack, func(n ast.Node) bool {
		stmt, ok := n.(*ast.IfStmt)
		if !ok {
			return false
		}

		for part := range ast.Preorder(stmt.Cond) {
			if call, ok := part.(*ast.CallExpr); ok && typeutil.IsMethod(typeutil.CalleeFunc(info, call), "time", "Timer", "Stop") {
				return true
			}
		}

		return false
	})
}

func isParen(n ast.Node) bool {
	_, ok := n.(*ast.ParenExpr)

	return ok
}

func inSynctest(pass *analysis.Pass, stack []ast.Node) bool {
	for _, n := range slices.Backward(stack) {
		call, ok := n.(*ast.CallExpr)
		if !ok {
			continue
		}

		fn := typeutil.CalleeFunc(pass.TypesInfo, call)
		if typeutil.IsFunc(fn, "testing/synctest", "Test") || typeutil.IsFunc(fn, "testing/synctest", "Run") {
			return true
		}
	}

	return false
}
