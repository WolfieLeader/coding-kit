package httpreq

import (
	"go/ast"
	"go/types"
	"net/http"
	"slices"
	"strings"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// signIns are the methods of a request, and of a router's context, that say who the visitor is.
var signIns = []string{"BasicAuth", "Cookie", "Cookies", "CookiesNamed"}

// HeaderRead returns the name of the header that e reads: Origin for
// r.Header.Get("origin"), c.GetHeader("Origin") of Gin and c.Get("Origin") of Fiber.
func (s *Scope) HeaderRead(e ast.Expr) string {
	if index, ok := ast.Unparen(e).(*ast.IndexExpr); ok && typeutil.IsNamedType(s.Info.TypeOf(index.X), "net/http", "Header") {
		return http.CanonicalHeaderKey(s.Text(index.Index))
	}
	call, ok := ast.Unparen(e).(*ast.CallExpr)
	if !ok {
		return ""
	}

	fn := typeutil.CalleeFunc(s.Info, call)

	switch {
	case typeutil.IsMethod(fn, "net/http", "Request", "Referer"):
		return "Referer"
	case len(call.Args) == 0:
		return ""
	case typeutil.IsMethod(fn, "net/http", "Header", "Get"), typeutil.IsMethod(fn, "net/http", "Header", "Values"),
		s.isOfContext(call, fn, "GetHeader"), isOfFiber(fn) && s.isOfContext(call, fn, "Get"):
		return http.CanonicalHeaderKey(s.Text(call.Args[0]))
	}

	return ""
}

// HeaderSet returns the name of the header that call sets and its value, or "":
// w.Header().Set(name, value), c.Header(name, value) of Gin and c.Set(name, value) of Fiber.
func (s *Scope) HeaderSet(call *ast.CallExpr, fn *types.Func) (string, ast.Expr) {
	isSet := typeutil.IsMethod(fn, "net/http", "Header", "Set") || typeutil.IsMethod(fn, "net/http", "Header", "Add") ||
		s.isOfContext(call, fn, "Header") || isOfFiber(fn) && s.isOfContext(call, fn, "Set")
	if !isSet || len(call.Args) != 2 {
		return "", nil
	}

	return http.CanonicalHeaderKey(s.Text(call.Args[0])), call.Args[1]
}

// ReadsSignIn reports r.Cookie("session"), r.BasicAuth() and the same of a router's context.
func (s *Scope) ReadsSignIn(call *ast.CallExpr, fn *types.Func) bool {
	return slices.ContainsFunc(signIns, func(name string) bool { return s.isOfContext(call, fn, name) })
}

// isOfContext reports a method of a request, or of what a router makes of one.
func (s *Scope) isOfContext(call *ast.CallExpr, fn *types.Func, name string) bool {
	sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr)

	return ok && fn != nil && fn.Name() == name && fn.Signature().Recv() != nil && IsRequest(s.Info.TypeOf(sel.X))
}

func isOfFiber(fn *types.Func) bool {
	return fn != nil && fn.Pkg() != nil && strings.HasPrefix(fn.Pkg().Path(), "github.com/gofiber/fiber")
}

// IsFiber reports a method of Fiber's context.
func (s *Scope) IsFiber(call *ast.CallExpr, name string) bool {
	fn := typeutil.CalleeFunc(s.Info, call)

	return isOfFiber(fn) && s.isOfContext(call, fn, name)
}
