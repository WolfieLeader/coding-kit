// Package shutdown reports common graceful-shutdown bugs in Go services:
//
//  1. signal.Notify or signal.NotifyContext listing os.Interrupt / SIGINT
//     without SIGTERM (containers and orchestrators send SIGTERM), also in a
//     variable, when nothing else in the package's non-test files handles it.
//     A program often catches SIGINT in a cross-platform file and SIGTERM in a
//     build-tagged one, so one call alone says nothing. Skipped when the
//     project's role is cli (typeutil.RoleEnv).
//  2. (*http.Server).Shutdown called with context.Background() or context.TODO()
//     instead of a bounded context.WithTimeout, also through a variable.
//  3. (*http.Server).Close called outside tests in a function that does not
//     also drain with Shutdown, unless it is a method of a type whose other
//     methods drain with Shutdown (a wrapper's Close beside its Shutdown).
package shutdown

import (
	"go/ast"
	"go/constant"
	"go/token"
	"go/types"
	"syscall"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports graceful-shutdown defects in non-test Go code.
var Analyzer = &analysis.Analyzer{
	Name: "shutdown",
	Doc:  "report packages that catch SIGINT but never SIGTERM, unbounded http.Server.Shutdown, and hard http.Server.Close",
	Run:  run,
}

func run(pass *analysis.Pass) (any, error) {
	var (
		signals signalLists
		closes  []serverClose
		drains  = map[*types.TypeName]bool{} // receiver types with a method that calls Shutdown
	)

	httpreq.Decls(pass, func(s *httpreq.Scope) {
		for call, fn := range s.Calls {
			switch {
			case typeutil.IsFunc(fn, "os/signal", "Notify") || typeutil.IsFunc(fn, "os/signal", "NotifyContext"):
				signals.add(s, call)
			case isServerMethod(fn, "Shutdown"):
				drains[receiver(s)] = true

				if hasNoLimit(s, call.Args[0]) {
					pass.Reportf(call.Args[0].Pos(), "http.Server.Shutdown called with unbounded context; pass a context.WithTimeout")
				}
			case isServerMethod(fn, "Close"):
				closes = append(closes, serverClose{call, s.Func(call), receiver(s)})
			}
		}
	})

	signals.report(pass)

	for _, c := range closes {
		// Close is right after a Shutdown that ran out of time, and as a
		// method beside another one that drains.
		if !callsServerShutdown(pass.TypesInfo, c.fn) && (c.recv == nil || !drains[c.recv]) {
			pass.Reportf(c.call.Pos(), "http.Server.Close immediately terminates active connections; prefer Shutdown with a timeout")
		}
	}

	return nil, nil
}

// serverClose is an http.Server.Close call, the function it is in, and that
// function's receiver type, if it is a method.
type serverClose struct {
	call *ast.CallExpr
	fn   ast.Node
	recv *types.TypeName
}

func isServerMethod(fn *types.Func, name string) bool {
	return typeutil.IsMethod(fn, "net/http", "Server", name)
}

// receiver returns the receiver type of the method that s is, or nil.
func receiver(s *httpreq.Scope) *types.TypeName {
	decl, ok := s.Decl.(*ast.FuncDecl)
	if !ok || decl.Recv == nil {
		return nil
	}

	t := s.Info.TypeOf(decl.Recv.List[0].Type)
	if ptr, isPtr := types.Unalias(t).(*types.Pointer); isPtr {
		t = ptr.Elem()
	}

	named, _ := types.Unalias(t).(*types.Named) // Go lets only a named type have methods

	return named.Origin().Obj()
}

// signalLists gathers the signals that a package catches with signal.Notify and
// NotifyContext.
type signalLists struct {
	intOnly    []ast.Node // calls with SIGINT and without SIGTERM
	handleTerm bool       // something catches SIGTERM, or can
}

func (l *signalLists) add(s *httpreq.Scope, call *ast.CallExpr) {
	signals := call.Args[1:]

	if call.Ellipsis.IsValid() {
		var items []ast.Expr

		if !s.Always(signals[0], func(e ast.Expr) bool {
			list, ok := e.(*ast.CompositeLit)
			if ok {
				items = append(items, list.Elts...)
			}

			return ok
		}) { // from elsewhere, or with more added
			l.handleTerm = true

			return
		}

		signals = items
	}

	hasInt, hasTerm := false, len(signals) == 0 // with no list, it catches every signal

	for _, e := range signals {
		hasInt = hasInt || isInterrupt(s.Info, e) || isSignal(s.Info, e, syscall.SIGINT)
		hasTerm = hasTerm || isSignal(s.Info, e, syscall.SIGTERM)
	}

	l.handleTerm = l.handleTerm || hasTerm

	if hasInt && !hasTerm {
		l.intOnly = append(l.intOnly, call)
	}
}

// report flags the SIGINT-only lists when nothing in the package catches
// SIGTERM. A cli is skipped: a person stops it with Ctrl-C, and a SIGINT
// handler there restores a terminal or cancels a prompt.
func (l *signalLists) report(pass *analysis.Pass) {
	if l.handleTerm || typeutil.Role() == "cli" {
		return
	}

	for _, at := range l.intOnly {
		pass.Reportf(at.Pos(), "signal handler listens for SIGINT/Interrupt and no call in this package catches syscall.SIGTERM; containers send SIGTERM")
	}
}

// isInterrupt matches os.Interrupt, which is a variable.
func isInterrupt(info *types.Info, e ast.Expr) bool {
	id := typeutil.UsedIdent(e)

	return id != nil && id.Name == "Interrupt" && typeutil.IsNamedType(info.TypeOf(e), "os", "Signal")
}

// isSignal matches syscall.SIGTERM, unix.SIGTERM and a constant made of one.
func isSignal(info *types.Info, e ast.Expr, want syscall.Signal) bool {
	number := info.Types[e].Value

	return number != nil && typeutil.IsNamedType(info.TypeOf(e), "syscall", "Signal") &&
		constant.Compare(number, token.EQL, constant.MakeInt64(int64(want)))
}

// hasNoLimit reports context.Background() and TODO(), also kept in a variable.
func hasNoLimit(s *httpreq.Scope, ctx ast.Expr) bool {
	return s.Always(ctx, func(e ast.Expr) bool {
		call, ok := ast.Unparen(e).(*ast.CallExpr)

		return ok && typeutil.IsContextRoot(s.Info, call)
	})
}

func callsServerShutdown(info *types.Info, root ast.Node) bool {
	for n := range ast.Preorder(root) {
		if call, ok := n.(*ast.CallExpr); ok && isServerMethod(typeutil.CalleeFunc(info, call), "Shutdown") {
			return true
		}
	}

	return false
}
