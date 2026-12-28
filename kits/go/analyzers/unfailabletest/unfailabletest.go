// Package unfailabletest reports tests that cannot fail for a wrong result:
//
//  1. A TestXxx(t *testing.T) that calls nothing but conversions and the
//     testing.T methods that cannot fail it (Parallel, Helper, Log ...): an
//     empty test, or a compile-time check such as var _ I = (*T)(nil) placed
//     in a test. An expression that can panic or wait, such as v.(I), rows[0]
//     or <-done, is code. A test that runs code and asserts nothing is not reported:
//     on public projects most such tests check on purpose that code does not
//     panic or race (go test -race), and an added assertion would be noise.
//  2. An assertion that compares two constants, such as
//     assert.Equal(t, 30*time.Second, DefaultTimeout) or
//     if DefaultPort != 8080 { t.Fatal(...) }: it restates the constant, so it
//     passes until someone edits it on purpose and then fails for no bug.
//     The if form counts only when its body does nothing but fail t. Sizes
//     and offsets from package unsafe, and runtime.GOOS and GOARCH, are left
//     out: they check a layout the compiler chooses, or gate by platform. So
//     is a constant of the package under test whose type is declared there
//     too, an enum such as StatusPaid: pinning its value guards the numbers
//     stored or sent. So is a named string (assert.Equal(t, "template:info",
//     cacheKey)), a key or name others read, and two named constants, which
//     must agree. Constants of package time name units, not values.
//
// An assertion in a loop over a slice that may be empty is not reported. Most
// such loops go over a table that the test writes out, and for the others a
// check of the length often stands in a helper, which one function cannot show.
package unfailabletest

import (
	"go/ast"
	goconstant "go/constant"
	"go/token"
	"go/types"
	"slices"
	"strings"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports tests that run no code and assertions on constants.
var Analyzer = &analysis.Analyzer{
	Name:     "unfailabletest",
	Doc:      "report tests that run no code and assertions that compare two constants",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

// quiet are the testing.T methods that cannot fail the test.
var quiet = []string{
	"Parallel", "Helper", "Name", "TempDir", "Setenv", "Chdir", "Cleanup", "Context",
	"Log", "Logf", "Attr", "Output", "ArtifactDir", "Deadline",
}

// comparisons are the testify functions that compare an expected value with
// an actual one, in that order after t.
var comparisons = []string{
	"Equal", "EqualValues", "Exactly", "NotEqual", "NotEqualValues",
	"Equalf", "EqualValuesf", "Exactlyf", "NotEqualf", "NotEqualValuesf",
}

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		nodes := []ast.Node{(*ast.File)(nil), (*ast.FuncDecl)(nil), (*ast.CallExpr)(nil), (*ast.IfStmt)(nil)}

		insp.Nodes(nodes, func(n ast.Node, push bool) bool {
			if !push {
				return false
			}

			switch n := n.(type) {
			case *ast.File:
				return !typeutil.IsGenerated(n) && typeutil.IsTestFile(pass, n)
			case *ast.FuncDecl:
				checkTest(pass, n)
			case *ast.CallExpr:
				checkAssertion(pass, n)
			case *ast.IfStmt:
				checkIf(pass, n)
			}

			return true
		})
	})
}

// checkTest reports a TestXxx(t *testing.T) that runs no code.
func checkTest(pass *analysis.Pass, fn *ast.FuncDecl) {
	if fn.Recv != nil || fn.Body == nil || !strings.HasPrefix(fn.Name.Name, "Test") || fn.Name.Name == "TestMain" {
		return
	}

	params := fn.Type.Params.List
	if len(params) != 1 || !typeutil.IsNamedOrPtr(pass.TypesInfo.TypeOf(params[0].Type), "testing", "T") {
		return
	}

	if runsCode(pass.TypesInfo, fn.Body) {
		return
	}

	pass.Reportf(fn.Name.Pos(), "%s runs no code, so it passes by construction: delete it, and keep a compile-time check "+
		"such as var _ I = (*T)(nil) at package level", fn.Name.Name)
}

// runsCode says whether body calls anything other than a conversion or a
// testing.T method that cannot fail the test, or can panic or wait without a call.
func runsCode(info *types.Info, body *ast.BlockStmt) bool {
	found := false

	ast.Inspect(body, func(n ast.Node) bool {
		found = found || canStop(info, n)

		call, ok := n.(*ast.CallExpr)
		if !ok || found {
			return !found
		}

		if tv, isConv := info.Types[call.Fun]; isConv && tv.IsType() {
			return true
		}

		fn := typeutil.CalleeFunc(info, call)
		found = fn == nil || !slices.ContainsFunc(quiet, func(name string) bool {
			return typeutil.IsMethod(fn, "testing", "T", name) ||
				typeutil.IsMethod(fn, "testing", "common", name)
		})

		return !found
	})

	return found
}

// canStop reports v.(I) without an ok, rows[0], rows[1:] and <-done. A map
// answers for every key, and generic[int] names a function.
func canStop(info *types.Info, n ast.Node) bool {
	switch n := n.(type) {
	case *ast.TypeAssertExpr:
		_, asksOK := info.TypeOf(n).(*types.Tuple)

		return n.Type != nil && !asksOK
	case *ast.IndexExpr:
		_, isMap := typeutil.Under[*types.Map](info.TypeOf(n.X))

		return info.Types[n.X].IsValue() && info.Types[n.Index].IsValue() && !isMap
	case *ast.SliceExpr:
		return true
	case *ast.UnaryExpr:
		return n.Op == token.ARROW
	}

	return false
}

// checkAssertion reports a testify comparison of two constants.
func checkAssertion(pass *analysis.Pass, call *ast.CallExpr) {
	fn := typeutil.CalleeFunc(pass.TypesInfo, call)
	if fn == nil || fn.Pkg() == nil || !slices.Contains(comparisons, fn.Name()) {
		return
	}

	path := fn.Pkg().Path()
	if path != "github.com/stretchr/testify/assert" && path != "github.com/stretchr/testify/require" {
		return
	}

	// assert.Equal(t, expected, actual) or a.Equal(expected, actual) on an *Assertions.
	args := call.Args
	if fn.Signature().Recv() == nil {
		if len(args) < 3 {
			return
		}

		args = args[1:]
	}

	if len(args) >= 2 && restates(pass, args[0], args[1]) {
		pass.Reportf(call.Pos(), message)
	}
}

// checkIf reports if a OP b { ... } on two constants in a test.
func checkIf(pass *analysis.Pass, stmt *ast.IfStmt) {
	cond, ok := ast.Unparen(stmt.Cond).(*ast.BinaryExpr)
	if !ok || (cond.Op != token.EQL && cond.Op != token.NEQ) {
		return
	}

	if restates(pass, cond.X, cond.Y) && onlyFails(pass.TypesInfo, stmt.Body) {
		pass.Reportf(stmt.Pos(), message)
	}
}

const message = "this assertion compares two constants: it restates the code and fails only when someone changes " +
	"the constant on purpose; delete it, or assert behavior that uses the constant"

// restates says whether x and y are constants whose comparison guards nothing:
// not a named string, and not two named constants, unless they are the same.
func restates(pass *analysis.Pass, x, y ast.Expr) bool {
	if !constant(pass, x) || !constant(pass, y) {
		return false
	}

	if types.ExprString(x) == types.ExprString(y) {
		return true
	}

	namedX, namedY := named(pass.TypesInfo, x), named(pass.TypesInfo, y)
	text := pass.TypesInfo.Types[x].Value.Kind() == goconstant.String

	return !(namedX && namedY) && !(text && (namedX || namedY))
}

// named says whether e reads a package's constant, other than a unit of
// package time. One declared in the test itself pins nothing.
func named(info *types.Info, e ast.Expr) bool {
	found := false

	ast.Inspect(e, func(n ast.Node) bool {
		if id, ok := n.(*ast.Ident); ok {
			if obj, isConst := info.Uses[id].(*types.Const); isConst && obj.Pkg() != nil && obj.Pkg().Path() != "time" &&
				obj.Parent() == obj.Pkg().Scope() {
				found = true
			}
		}

		return !found
	})

	return found
}

// constant says whether e is a compile-time constant that does not come from
// package unsafe (a layout the compiler picks), runtime (GOOS and GOARCH,
// which gate a block by platform), or an enum of the package under test (a
// constant of a type declared beside it, whose value is a wire contract).
func constant(pass *analysis.Pass, e ast.Expr) bool {
	info := pass.TypesInfo
	tested := strings.TrimSuffix(pass.Pkg.Path(), "_test")

	tv, ok := info.Types[e]
	if !ok || tv.Value == nil {
		return false
	}

	skip := false

	ast.Inspect(e, func(n ast.Node) bool {
		id, ok := n.(*ast.Ident)
		if !ok {
			return !skip
		}

		obj := info.Uses[id]
		if obj == nil || obj.Pkg() == nil {
			return true
		}

		named, isNamed := types.Unalias(obj.Type()).(*types.Named)
		_, isConst := obj.(*types.Const)
		skip = skip || obj.Pkg() == types.Unsafe || obj.Pkg().Path() == "runtime" ||
			isConst && isNamed && obj.Pkg().Path() == tested && named.Obj().Pkg() == obj.Pkg()

		return !skip
	})

	return !skip
}

// onlyFails says whether every statement in body fails the test: the
// shape of an assertion, not of a block that a constant gates.
func onlyFails(info *types.Info, body *ast.BlockStmt) bool {
	return len(body.List) > 0 && !slices.ContainsFunc(body.List, func(stmt ast.Stmt) bool {
		expr, ok := stmt.(*ast.ExprStmt)
		if !ok {
			return true
		}

		call, ok := ast.Unparen(expr.X).(*ast.CallExpr)
		if !ok {
			return true
		}

		fn := typeutil.CalleeFunc(info, call)

		return !slices.ContainsFunc([]string{"Error", "Errorf", "Fatal", "Fatalf", "Fail", "FailNow"}, func(name string) bool {
			return typeutil.IsMethod(fn, "testing", "T", name) || typeutil.IsMethod(fn, "testing", "common", name)
		})
	})
}
