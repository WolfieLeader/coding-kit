// Package testclock reports wall-clock waits in unit tests (*_test.go) outside
// testing/synctest bubbles.
//
// forbidigo catches time.Sleep in tests, but agents routinely disguise sleeps
// as <-time.After(...), <-time.NewTimer(...).C or time.Tick(...). A wait in a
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
		}

		insp.WithStack(nodes, func(n ast.Node, push bool, stack []ast.Node) bool {
			if !push {
				return false
			}

			if f, isFile := n.(*ast.File); isFile {
				return isUnitTestFile(pass, f)
			}

			if call, isCall := n.(*ast.CallExpr); isCall {
				checkCall(pass, call, stack)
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

func checkCall(pass *analysis.Pass, call *ast.CallExpr, stack []ast.Node) {
	if inSynctest(pass, stack) {
		return
	}

	fn := typeutil.CalleeFunc(pass.TypesInfo, call)
	switch {
	case typeutil.IsFunc(fn, "time", "Tick"):
		pass.Reportf(call.Pos(), "time.Tick leaks and uses wall-clock time in unit tests; use testing/synctest or a fake clock")
	case typeutil.IsFunc(fn, "time", "After") && isBareReceive(stack) && !outlivesTest(pass.TypesInfo, call) && !pausesPolling(pass.TypesInfo, stack):
		pass.Reportf(call.Pos(), "bare <-time.After is a wall-clock sleep in unit tests; use testing/synctest or synchronization")
	case (typeutil.IsFunc(fn, "time", "NewTimer") || typeutil.IsFunc(fn, "time", "NewTicker")) &&
		isBareReceive(stack[:len(stack)-1]) && !outlivesTest(pass.TypesInfo, call) && !pausesPolling(pass.TypesInfo, stack):
		pass.Reportf(call.Pos(), "bare <-time.%s(...).C is a wall-clock sleep in unit tests; use testing/synctest or synchronization", fn.Name())
	}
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

// isBareReceive reports whether the last node of stack is directly received
// from (<-time.After(...)) outside a select case (CommClause). Select timeout guards are allowed.
func isBareReceive(stack []ast.Node) bool {
	if len(stack) < 2 {
		return false
	}

	unary, ok := stack[len(stack)-2].(*ast.UnaryExpr)
	if !ok || unary.Op != token.ARROW {
		return false
	}

	for i := len(stack) - 3; i >= 0; i-- {
		switch node := stack[i].(type) {
		case *ast.ParenExpr:
			continue
		case *ast.ExprStmt, *ast.AssignStmt:
			if i > 0 {
				if cc, ok := stack[i-1].(*ast.CommClause); ok && cc.Comm == node {
					return false
				}
			}

			return true
		default:
			return true
		}
	}

	return true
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
