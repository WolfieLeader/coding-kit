// Package shutdown reports common graceful-shutdown bugs in Go services:
//
//  1. signal.Notify or signal.NotifyContext listing os.Interrupt / SIGINT
//     without SIGTERM (containers and orchestrators send SIGTERM), also in a
//     variable, when nothing else in the package's non-test files handles it.
//     A program often catches SIGINT in a cross-platform file and SIGTERM in a
//     build-tagged one, so one call alone says nothing. Skipped when the
//     project's role is cli (typeutil.RoleEnv).
//  2. (*http.Server).Shutdown called with context.Background() or context.TODO()
//     instead of a bounded context.WithTimeout, also through a variable or in
//     context.WithoutCancel, WithCancel or WithValue; and with a context that
//     has ended already, since the code before it waited for its Done, so that
//     Shutdown returns at once. What is made from an ended context has ended too.
//  3. (*http.Server).Close called outside tests in a function that does not
//     also drain with Shutdown, itself or in a function of the package, unless
//     it is a method of a type whose other methods drain with Shutdown (a
//     wrapper's Close beside its Shutdown).
package shutdown

import (
	"go/ast"
	"go/constant"
	"go/token"
	"go/types"
	"strings"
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

				if hasNoLimit(s, call.Args[0], map[*types.Var]bool{}) {
					pass.Reportf(call.Args[0].Pos(), "http.Server.Shutdown called with unbounded context; pass a context.WithTimeout")
				} else if hasEnded(s, call.Args[0], call) {
					pass.Reportf(call.Args[0].Pos(), "this context has ended already, so http.Server.Shutdown returns at once and open requests are cut off; "+
						"pass a context.WithTimeout made from context.WithoutCancel(ctx)")
				}
			case isServerMethod(fn, "Close"):
				closes = append(closes, serverClose{call, receiver(s), drainsServer(s, call)})
			}
		}
	})

	signals.report(pass)

	for _, c := range closes {
		// Close is right after a Shutdown that ran out of time, and as a
		// method beside another one that drains.
		if !c.isAfterDrain && (c.recv == nil || !drains[c.recv]) {
			pass.Reportf(c.call.Pos(), "http.Server.Close immediately terminates active connections; prefer Shutdown with a timeout")
		}
	}

	return nil, nil
}

// serverClose is an http.Server.Close call, the receiver type of the method it is
// in, if any, and whether the function around it drains the server too.
type serverClose struct {
	call         *ast.CallExpr
	recv         *types.TypeName
	isAfterDrain bool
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

// hasNoLimit reports context.Background() and TODO(), also kept in a variable, and what
// is made from one without a deadline: WithCancel, WithoutCancel, WithValue.
func hasNoLimit(s *httpreq.Scope, ctx ast.Expr, seen map[*types.Var]bool) bool {
	if v := s.Var(ctx); v != nil {
		if seen[v] {
			return true // ctx = context.WithValue(ctx, k, v): as sure as the rest of ctx
		}

		seen[v] = true
	}

	return s.Always(ctx, func(e ast.Expr) bool {
		call, ok := ast.Unparen(e).(*ast.CallExpr)
		if !ok {
			return false
		}

		switch fn := typeutil.CalleeFunc(s.Info, call); {
		case typeutil.IsContextRoot(s.Info, call), typeutil.IsFunc(fn, "context", "WithoutCancel"):
			return true
		case typeutil.IsFunc(fn, "context", "WithValue"):
			return hasNoLimit(s, call.Args[0], seen)
		case typeutil.IsFunc(fn, "context", "WithCancel"), typeutil.IsFunc(fn, "context", "WithCancelCause"):
			return hasNoLimit(s, call.Args[0], seen) && !isCancelled(s, call)
		}

		return false
	})
}

// isCancelled reports whether the cancel that call returns is there for more than a defer:
// a second signal, or a timer, can end the wait.
func isCancelled(s *httpreq.Scope, call *ast.CallExpr) bool {
	var cancel *types.Var

	deferred, uses := 0, 0

	for n := range ast.Preorder(s.Decl) {
		switch n := n.(type) {
		case *ast.AssignStmt:
			if n.Rhs[0] == ast.Expr(call) && len(n.Lhs) == 2 {
				cancel = s.Var(n.Lhs[1])
			}
		case *ast.DeferStmt:
			if cancel != nil && s.Var(n.Call.Fun) == cancel {
				deferred++
			}
		case *ast.Ident:
			if cancel != nil && s.Info.Uses[n] == types.Object(cancel) {
				uses++
			}
		}
	}

	return uses > deferred
}

// hasEnded reports a context whose Done the code waited for before at, or one that was made
// from such a context.
func hasEnded(s *httpreq.Scope, ctx ast.Expr, at ast.Node) bool {
	if call, ok := ast.Unparen(ctx).(*ast.CallExpr); ok {
		fn := typeutil.CalleeFunc(s.Info, call)
		isChild := fn != nil && fn.Pkg() != nil && fn.Pkg().Path() == "context" && strings.HasPrefix(fn.Name(), "With") && fn.Name() != "WithoutCancel"

		return isChild && hasEnded(s, call.Args[0], call)
	}

	v := s.Var(ctx)
	if v == nil {
		return false
	}

	var last ast.Expr // what v was given before at

	for _, held := range s.Given(v) {
		if held.Pos() < at.Pos() && (last == nil || held.Pos() > last.Pos()) {
			last = held
		}
	}

	for n := range ast.Preorder(s.Decl) {
		wait, ok := n.(*ast.ExprStmt)
		if ok && (last == nil || wait.Pos() > last.Pos()) && s.Var(doneOf(s, wait.X)) == v && s.IsBefore(wait, at) {
			return true
		}
	}

	return last != nil && hasEnded(s, last, last)
}

// doneOf returns the ctx of <-ctx.Done(), or nil.
func doneOf(s *httpreq.Scope, e ast.Expr) ast.Expr {
	receive, ok := ast.Unparen(e).(*ast.UnaryExpr)
	if !ok {
		return nil
	}

	call, _ := ast.Unparen(receive.X).(*ast.CallExpr)
	if !typeutil.IsMethod(typeutil.CalleeFunc(s.Info, call), "context", "Context", "Done") {
		return nil
	}

	sel, _ := ast.Unparen(call.Fun).(*ast.SelectorExpr) // a method is called on something

	return sel.X
}

// drainsServer reports whether the function around a Close calls Shutdown too, itself or
// in a function of the package. A closure that is deferred, or runs beside it, is a part of it.
func drainsServer(s *httpreq.Scope, call *ast.CallExpr) bool {
	fn := s.Func(call)

	for n := range ast.Preorder(s.Decl) {
		switch n := n.(type) {
		case *ast.DeferStmt:
			if ast.Node(n.Call.Fun) == fn {
				fn = s.Func(n)
			}
		case *ast.GoStmt:
			if ast.Node(n.Call.Fun) == fn {
				fn = s.Func(n)
			}
		}
	}

	return callsShutdown(s, fn, map[ast.Node]bool{})
}

func callsShutdown(s *httpreq.Scope, root ast.Node, seen map[ast.Node]bool) bool {
	if seen[root] {
		return false
	}

	seen[root] = true

	for n := range ast.Preorder(root) {
		call, ok := n.(*ast.CallExpr)
		if !ok {
			continue
		}

		fn := typeutil.CalleeFunc(s.Info, call)
		if isServerMethod(fn, "Shutdown") {
			return true
		}

		if body := s.Body(fn); body != nil && callsShutdown(s, body, seen) {
			return true
		}
	}

	return false
}
