// Package gooselock reports goose (github.com/pressly/goose/v3, the kit's
// migration runner) runs that take no lock, so two deploys that migrate at
// once both apply the same pending migration. Facts are from goose v3.30.2:
//
//  1. The package-level functions that apply or roll back migrations (Up,
//     Down, Redo, Reset, Run and their To, ByOne and Context forms) lock
//     nothing. Each use is reported, a call or a function value, unless Run
//     is given a constant command that applies nothing (status, version,
//     create, fix), or the package or one it imports sets a dialect goose has
//     no locker for, or one from a variable.
//  2. A Provider locks only with WithSessionLocker or WithLocker: "If
//     WithSessionLocker is not called, locking is disabled"
//     (provider_options.go:70-73). A NewProvider call is reported when its
//     dialect is a constant goose has a locker for, every option it passes is
//     a goose option call, and none of them is a locker; options passed as a
//     variable or a slice are trusted.
//  3. goose has lockers for PostgreSQL and MySQL only (lock/postgres.go,
//     lock/mysql.go), and the package-level functions run on postgres until
//     SetDialect names another (dialect.go).
//
// Test files are skipped: a test migrates a database of its own.
package gooselock

import (
	"go/ast"
	"go/constant"
	"go/types"
	"slices"
	"strings"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

const goose = "github.com/pressly/goose/v3"

// runners are goose's package-level functions that apply or roll back
// migrations (up.go, down.go, redo.go, reset.go, goose.go at v3.30.2).
var runners = []string{
	"Up", "UpContext", "UpTo", "UpToContext", "UpByOne", "UpByOneContext",
	"Down", "DownContext", "DownTo", "DownToContext", "Redo", "RedoContext", "Reset", "ResetContext",
	"Run", "RunContext", "RunWithOptions", "RunWithOptionsContext",
}

// applying are the Run commands that apply or roll back migrations (goose.go,
// run).
var applying = []string{"up", "up-by-one", "up-to", "down", "down-to", "redo", "reset"}

// fixes maps the dialects goose has a locker for, as SetDialect and the
// Dialect constants spell them (dialect.go, database/dialects.go), to the
// option that locks (lock/postgres.go, lock/mysql.go).
var fixes = map[string]string{
	"postgres": "goose.WithSessionLocker(locker), with locker from lock.NewPostgresSessionLocker",
	"pgx":      "goose.WithSessionLocker(locker), with locker from lock.NewPostgresSessionLocker",
	"mysql":    "goose.WithLocker(locker), with locker from lock.NewMySQLTableLocker",
}

// noLocker marks a package that sets a goose dialect with no locker, itself
// or through a package it imports.
type noLocker struct{}

func (*noLocker) AFact() {}

func (*noLocker) String() string { return "noLocker" }

// Analyzer reports goose migration runs that take no lock.
var Analyzer = &analysis.Analyzer{
	Name:      "gooselock",
	Doc:       "report goose migration runs that take no lock: the package-level Up, Down and Run functions, and NewProvider without WithSessionLocker or WithLocker",
	Run:       run,
	FactTypes: []analysis.Fact{new(noLocker)},
}

func run(pass *analysis.Pass) (any, error) {
	// The package-level functions run on the dialect SetDialect last set,
	// postgres before any; "" stands for one with no locker.
	dialect, usesGoose := "postgres", false
	for _, imp := range pass.Pkg.Imports() {
		usesGoose = usesGoose || imp.Path() == goose
		if pass.ImportPackageFact(imp, new(noLocker)) {
			dialect = ""
		}
	}

	// This runs on every dependency, and few of them use goose: only those get an index of their syntax.
	var insp *inspector.Inspector
	if usesGoose {
		insp = inspector.New(pass.Files)
		visit(pass, insp, (*ast.CallExpr)(nil), func(n ast.Node, _ []ast.Node) {
			call, _ := n.(*ast.CallExpr)
			if dialect != "" && typeutil.IsFunc(typeutil.CalleeFunc(pass.TypesInfo, call), goose, "SetDialect") && len(call.Args) == 1 {
				dialect = lockable(pass, call.Args[0])
			}
		})
	}

	if dialect == "" {
		pass.ExportPackageFact(new(noLocker))
	}

	if usesGoose {
		visit(pass, insp, (*ast.Ident)(nil), func(n ast.Node, stack []ast.Node) {
			id, _ := n.(*ast.Ident)
			checkUse(pass, id, stack, dialect)
		})
	}

	return nil, nil
}

// visit calls f on each node of the type outside generated and test files.
func visit(pass *analysis.Pass, insp *inspector.Inspector, typ ast.Node, f func(ast.Node, []ast.Node)) {
	insp.WithStack([]ast.Node{(*ast.File)(nil), typ}, func(n ast.Node, push bool, stack []ast.Node) bool {
		if !push {
			return false
		}

		if file, ok := n.(*ast.File); ok {
			return !typeutil.IsGenerated(file) && !typeutil.IsTestFile(pass, file)
		}

		f(n, stack)

		return true
	})
}

// checkUse reports a use of a goose runner, or a NewProvider call that takes
// no lock. stack ends with id, and dialect is the one the package-level
// functions run on.
func checkUse(pass *analysis.Pass, id *ast.Ident, stack []ast.Node, dialect string) {
	fn, ok := pass.TypesInfo.Uses[id].(*types.Func)
	if !ok || fn.Pkg() == nil || fn.Pkg().Path() != goose {
		return
	}

	// The expression that names fn, goose.Up or a dot-imported Up, and the
	// call it makes, if any.
	var expr ast.Expr = id
	above := stack[:len(stack)-1]
	if sel, ok := above[len(above)-1].(*ast.SelectorExpr); ok && sel.Sel == id {
		expr, above = sel, above[:len(above)-1]
	}
	for {
		if _, ok := above[len(above)-1].(*ast.ParenExpr); !ok {
			break
		}
		above = above[:len(above)-1]
	}
	call, ok := above[len(above)-1].(*ast.CallExpr)
	if ok && ast.Unparen(call.Fun) != expr {
		call = nil
	}

	switch {
	case dialect != "" && slices.ContainsFunc(runners, func(name string) bool { return typeutil.IsFunc(fn, goose, name) }) && applies(pass, fn, call):
		pass.Reportf(expr.Pos(), "goose.%s takes no lock, so two deploys that migrate at once apply the same migration twice: "+
			"run goose.NewProvider and pass %s", fn.Name(), fixes[dialect])
	case typeutil.IsFunc(fn, goose, "NewProvider") && call != nil:
		if dialect := unlocked(pass, call); dialect != "" {
			pass.Reportf(call.Pos(), "a goose Provider without WithSessionLocker or WithLocker takes no lock, so two deploys that "+
				"migrate at once apply the same migration twice: pass %s", fixes[dialect])
		}
	}
}

// applies reports whether a runner may apply a migration: any runner but a
// Run call whose command is a constant that applies none. In Run(args()) one call
// fills every argument, and no constant is in sight.
func applies(pass *analysis.Pass, fn *types.Func, call *ast.CallExpr) bool {
	if call == nil || !strings.HasPrefix(fn.Name(), "Run") {
		return true
	}

	at := 0
	if strings.HasSuffix(fn.Name(), "Context") {
		at = 1
	}
	if at >= len(call.Args) {
		return true
	}

	command, ok := constString(pass, call.Args[at])

	return !ok || slices.Contains(applying, command)
}

// lockable returns a dialect's name when it is a constant goose has a locker
// for, and "" otherwise.
func lockable(pass *analysis.Pass, dialect ast.Expr) string {
	if name, ok := constString(pass, dialect); ok && fixes[name] != "" {
		return name
	}

	return ""
}

func constString(pass *analysis.Pass, expr ast.Expr) (string, bool) {
	value := pass.TypesInfo.Types[expr].Value
	if value == nil || value.Kind() != constant.String {
		return "", false
	}

	return constant.StringVal(value), true
}

// unlocked returns a NewProvider call's dialect when goose has a locker for
// it, and its options are all goose option calls and none of them is a
// locker; it returns "" otherwise. The options start at the fourth argument:
// dialect, db, fsys, opts...
func unlocked(pass *analysis.Pass, call *ast.CallExpr) string {
	dialect := lockable(pass, call.Args[0])
	if dialect == "" {
		return ""
	}

	for _, arg := range call.Args[3:] {
		opt, ok := ast.Unparen(arg).(*ast.CallExpr)
		if !ok {
			return ""
		}

		fn := typeutil.CalleeFunc(pass.TypesInfo, opt)
		if fn == nil || fn.Pkg() == nil || fn.Pkg().Path() != goose ||
			typeutil.IsFunc(fn, goose, "WithSessionLocker") || typeutil.IsFunc(fn, goose, "WithLocker") {
			return ""
		}
	}

	return dialect
}
