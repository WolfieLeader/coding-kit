// Package gooselock reports goose (github.com/pressly/goose/v3, the kit's
// migration runner) runs that take no lock, so two deploys that migrate at
// once both apply the same pending migration. Facts are from goose v3.30.2:
//
//  1. The package-level functions that apply or roll back migrations (Up,
//     Down, Redo, Reset, Run and their To, ByOne and Context forms) lock
//     nothing.
//  2. A Provider locks only with WithSessionLocker or WithLocker: "If
//     WithSessionLocker is not called, locking is disabled"
//     (provider_options.go:70-73). A NewProvider call is reported when every
//     option it passes is a goose option call and none of them is a locker;
//     options passed as a variable or a slice are trusted.
//
// Test files are skipped: a test migrates a database of its own.
package gooselock

import (
	"go/ast"
	"slices"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/go/vet/internal/typeutil"
)

const goose = "github.com/pressly/goose/v3"

// runners are goose's package-level functions that apply or roll back
// migrations (up.go, down.go, redo.go, reset.go, goose.go at v3.30.2).
var runners = []string{
	"Up", "UpContext", "UpTo", "UpToContext", "UpByOne", "UpByOneContext",
	"Down", "DownContext", "DownTo", "DownToContext", "Redo", "RedoContext", "Reset", "ResetContext",
	"Run", "RunContext", "RunWithOptions", "RunWithOptionsContext",
}

// Analyzer reports goose migration runs that take no lock.
var Analyzer = &analysis.Analyzer{
	Name:     "gooselock",
	Doc:      "report goose migration runs that take no lock: the package-level Up, Down and Run functions, and NewProvider without WithSessionLocker or WithLocker",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		insp.WithStack([]ast.Node{(*ast.File)(nil), (*ast.CallExpr)(nil)}, func(n ast.Node, push bool, _ []ast.Node) bool {
			if !push {
				return false
			}

			switch n := n.(type) {
			case *ast.File:
				return !typeutil.IsGenerated(n) && !typeutil.IsTestFile(pass, n)
			case *ast.CallExpr:
				checkCall(pass, n)
			}

			return true
		})
	})
}

func checkCall(pass *analysis.Pass, call *ast.CallExpr) {
	fn := typeutil.CalleeFunc(pass.TypesInfo, call)
	if fn == nil || fn.Pkg() == nil || fn.Pkg().Path() != goose {
		return
	}

	switch {
	case slices.ContainsFunc(runners, func(name string) bool { return typeutil.IsFunc(fn, goose, name) }):
		pass.Reportf(call.Pos(), "goose.%s takes no lock, so two deploys that migrate at once apply the same migration twice: "+
			"run goose.NewProvider(..., goose.WithSessionLocker(locker)), with locker from lock.NewPostgresSessionLocker", fn.Name())
	case typeutil.IsFunc(fn, goose, "NewProvider") && unlocked(pass, call):
		pass.Reportf(call.Pos(), "a goose Provider without WithSessionLocker or WithLocker takes no lock, so two deploys that migrate "+
			"at once apply the same migration twice: pass goose.WithSessionLocker(locker), with locker from lock.NewPostgresSessionLocker")
	}
}

// unlocked reports whether a NewProvider call's options are all goose option
// calls and none of them is a locker. The options start at the fourth
// argument: dialect, db, fsys, opts...
func unlocked(pass *analysis.Pass, call *ast.CallExpr) bool {
	if len(call.Args) < 3 {
		return false
	}

	for _, arg := range call.Args[3:] {
		opt, ok := ast.Unparen(arg).(*ast.CallExpr)
		if !ok {
			return false
		}

		fn := typeutil.CalleeFunc(pass.TypesInfo, opt)
		if fn == nil || fn.Pkg() == nil || fn.Pkg().Path() != goose ||
			typeutil.IsFunc(fn, goose, "WithSessionLocker") || typeutil.IsFunc(fn, goose, "WithLocker") {
			return false
		}
	}

	return true
}
