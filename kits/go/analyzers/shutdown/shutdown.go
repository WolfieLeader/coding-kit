// Package shutdown reports common graceful-shutdown bugs in Go services:
//
//  1. signal.Notify or signal.NotifyContext listing os.Interrupt / SIGINT
//     without SIGTERM (containers and orchestrators send SIGTERM), when no
//     other call in the package's non-test files handles SIGTERM. A program
//     often catches SIGINT in a cross-platform file and SIGTERM in a
//     build-tagged one, so one call alone says nothing. Skipped when the
//     project's role is cli (typeutil.RoleEnv).
//  2. (*http.Server).Shutdown called with context.Background() or context.TODO()
//     instead of a bounded context.WithTimeout.
//  3. (*http.Server).Close called outside tests in a function that does not
//     also drain with Shutdown, unless it is a method of a type whose other
//     methods drain with Shutdown (a wrapper's Close beside its Shutdown).
package shutdown

import (
	"go/ast"
	"go/types"
	"slices"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports graceful-shutdown defects in non-test Go code.
var Analyzer = &analysis.Analyzer{
	Name:     "shutdown",
	Doc:      "report packages that catch SIGINT but never SIGTERM, unbounded http.Server.Shutdown, and hard http.Server.Close",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		var (
			signals signalCalls
			closes  []serverClose
			drains  = map[*types.TypeName]bool{} // receiver types with a method that calls Shutdown
		)

		nodes := []ast.Node{
			(*ast.File)(nil),
			(*ast.CallExpr)(nil),
		}

		insp.WithStack(nodes, func(n ast.Node, push bool, stack []ast.Node) bool {
			if !push {
				return false
			}

			if f, isFile := n.(*ast.File); isFile {
				return !typeutil.IsGenerated(f) && !typeutil.IsTestFile(pass, f)
			}

			call, isCall := n.(*ast.CallExpr)
			if !isCall {
				return true
			}

			fn := typeutil.CalleeFunc(pass.TypesInfo, call)
			if fn == nil {
				return true
			}

			switch {
			case typeutil.IsFunc(fn, "os/signal", "Notify") || typeutil.IsFunc(fn, "os/signal", "NotifyContext"):
				signals.add(pass, call)
			case typeutil.IsMethod(fn, "net/http", "Server", "Shutdown"):
				checkServerShutdown(pass, call)
				if recv := receiver(pass.TypesInfo, stack); recv != nil {
					drains[recv] = true
				}
			case typeutil.IsMethod(fn, "net/http", "Server", "Close"):
				closes = append(closes, serverClose{call, enclosingFunc(stack), receiver(pass.TypesInfo, stack)})
			}

			return true
		})

		signals.report(pass)

		for _, c := range closes {
			checkServerClose(pass, c, drains)
		}
	})
}

// serverClose is an http.Server.Close call, the function it is in, and that
// function's receiver type, if it is a method.
type serverClose struct {
	call *ast.CallExpr
	fn   ast.Node
	recv *types.TypeName
}

// receiver returns the receiver type of the method the stack is in, or nil.
func receiver(info *types.Info, stack []ast.Node) *types.TypeName {
	for _, n := range stack {
		decl, ok := n.(*ast.FuncDecl)
		if !ok || decl.Recv == nil || len(decl.Recv.List) == 0 {
			continue
		}

		t := info.TypeOf(decl.Recv.List[0].Type)
		if ptr, isPtr := types.Unalias(t).(*types.Pointer); isPtr {
			t = ptr.Elem()
		}

		if named, isNamed := types.Unalias(t).(*types.Named); isNamed {
			return named.Origin().Obj()
		}
	}

	return nil
}

// signalCalls gathers a package's signal.Notify and NotifyContext calls.
type signalCalls struct {
	intOnly     []*ast.CallExpr // calls that catch SIGINT without SIGTERM
	handlesTerm bool            // some call catches SIGTERM
}

func (s *signalCalls) add(pass *analysis.Pass, call *ast.CallExpr) {
	hasInt, hasTerm := notifySignals(pass, call)
	s.handlesTerm = s.handlesTerm || hasTerm

	if hasInt && !hasTerm {
		s.intOnly = append(s.intOnly, call)
	}
}

// report flags the SIGINT-only calls when no call in the package catches
// SIGTERM. A cli is skipped: a person stops it with Ctrl-C, and a SIGINT
// handler there restores a terminal or cancels a prompt.
func (s *signalCalls) report(pass *analysis.Pass) {
	if s.handlesTerm || typeutil.Role() == "cli" {
		return
	}

	for _, call := range s.intOnly {
		pass.Reportf(call.Pos(), "signal handler listens for SIGINT/Interrupt and no call in this package catches syscall.SIGTERM; containers send SIGTERM")
	}
}

// notifySignals says whether a signal.Notify or signal.NotifyContext call
// lists SIGINT (or os.Interrupt) and SIGTERM.
func notifySignals(pass *analysis.Pass, call *ast.CallExpr) (hasInt, hasTerm bool) {
	// First arg is chan<- os.Signal (Notify) or context.Context (NotifyContext).
	if len(call.Args) <= 1 {
		return false, false
	}

	for _, arg := range call.Args[1:] {
		if isSignal(pass.TypesInfo, arg, "os", "Interrupt") ||
			isSignal(pass.TypesInfo, arg, "syscall", "SIGINT") ||
			isSignalSuffix(pass.TypesInfo, arg, "unix", "SIGINT") {
			hasInt = true
		}

		if isSignal(pass.TypesInfo, arg, "syscall", "SIGTERM") ||
			isSignalSuffix(pass.TypesInfo, arg, "unix", "SIGTERM") {
			hasTerm = true
		}
	}

	return hasInt, hasTerm
}

func checkServerShutdown(pass *analysis.Pass, call *ast.CallExpr) {
	if len(call.Args) != 1 {
		return
	}

	argCall, ok := ast.Unparen(call.Args[0]).(*ast.CallExpr)
	if !ok {
		return
	}

	if typeutil.IsContextRoot(pass.TypesInfo, argCall) {
		pass.Reportf(call.Args[0].Pos(), "http.Server.Shutdown called with unbounded context; pass a context.WithTimeout")
	}
}

func checkServerClose(pass *analysis.Pass, c serverClose, drains map[*types.TypeName]bool) {
	// Allow Close() when the enclosing function also calls Shutdown() (e.g.
	// fallback hard-close after a timed-out graceful drain), or when another
	// method of the same type drains with Shutdown.
	if c.fn != nil && callsServerShutdown(pass.TypesInfo, c.fn) || c.recv != nil && drains[c.recv] {
		return
	}

	pass.Reportf(c.call.Pos(), "http.Server.Close immediately terminates active connections; prefer Shutdown with a timeout")
}

func enclosingFunc(stack []ast.Node) ast.Node {
	for _, n := range slices.Backward(stack) {
		switch n.(type) {
		case *ast.FuncDecl, *ast.FuncLit:
			return n
		}
	}

	return nil
}

func callsServerShutdown(info *types.Info, root ast.Node) bool {
	found := false

	ast.Inspect(root, func(n ast.Node) bool {
		if found {
			return false
		}

		call, ok := n.(*ast.CallExpr)
		if !ok {
			return true
		}

		if typeutil.IsMethod(typeutil.CalleeFunc(info, call), "net/http", "Server", "Shutdown") {
			found = true

			return false
		}

		return true
	})

	return found
}

func isSignal(info *types.Info, expr ast.Expr, pkgPath, name string) bool {
	sel, ok := ast.Unparen(expr).(*ast.SelectorExpr)
	if !ok || sel.Sel.Name != name {
		return false
	}

	obj := info.Uses[sel.Sel]

	return obj != nil && obj.Pkg() != nil && obj.Pkg().Path() == pkgPath
}

func isSignalSuffix(info *types.Info, expr ast.Expr, pkgSuffix, name string) bool {
	sel, ok := ast.Unparen(expr).(*ast.SelectorExpr)
	if !ok || sel.Sel.Name != name {
		return false
	}

	obj := info.Uses[sel.Sel]
	if obj == nil || obj.Pkg() == nil {
		return false
	}

	p := obj.Pkg().Path()

	return p == pkgSuffix || slices.Contains([]string{"golang.org/x/sys/" + pkgSuffix}, p)
}
