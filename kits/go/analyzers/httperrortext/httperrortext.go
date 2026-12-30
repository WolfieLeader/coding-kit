// Package httperrortext reports an error's text sent with a constant 5xx
// status. A server error comes from below the handler: a database, a file, an
// upstream call. Its text can name hosts, users, file paths, SQL or secrets,
// and the client did nothing to cause it. Log the error and send
// http.StatusText(code).
//
// These ways of sending it count: http.Error, a function that gets the
// ResponseWriter or a router's context, the status and the text, any write to
// the ResponseWriter after its WriteHeader in the same block, and the errors
// that Echo, Fiber, gRPC and Connect turn into an answer.
//
// The message counts as an error's text when it holds x.Error() on an error,
// an error passed to fmt's Sprint or Fprint functions, or a variable that was
// given such a text on a way to the answer and nothing else after it. A 4xx
// status is not reported: it names the caller's own mistake, such as a body
// that failed to decode. Nor is a status known only at run time. In a cli
// (typeutil.RoleEnv) nothing is: its server answers the person who started the
// program, and they need to read what failed.
package httperrortext

import (
	"go/ast"
	"go/constant"
	"go/token"
	"go/types"
	"slices"
	"strings"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports an error's text sent to the client with a 5xx status.
var Analyzer = &analysis.Analyzer{
	Name: "httperrortext",
	Doc:  "report an error's text sent to the client with a 5xx status; log the error and send http.StatusText(code)",
	Run:  run,
}

const (
	connectV1 = "connectrpc.com/connect"
	connectV2 = "connectrpc.com/connect/v2"
	grpc      = "google.golang.org/grpc/status"

	message = "%s sends the error's text to the client with a 5xx status, " +
		"and it can name hosts, users, paths, SQL or secrets: log the error and send http.StatusText(code)"
	rpcMessage     = "%s sends the error's text to the client: log the error and send a public message"
	connectMessage = "%s sends the error's text to the client: send a public message and attach the error with WithCause"
)

// errorMakers are the functions whose error a router answers with: the status is the first argument.
var errorMakers = map[string]string{
	"github.com/gofiber/fiber/v2": "NewError",
	"github.com/gofiber/fiber/v3": "NewError",
	"github.com/labstack/echo/v4": "NewHTTPError",
	"github.com/labstack/echo/v5": "NewHTTPError",
}

func run(pass *analysis.Pass) (any, error) {
	if typeutil.Role() == "cli" {
		return nil, nil
	}

	httpreq.Decls(pass, func(s *httpreq.Scope) {
		c := &checker{pass: pass, scope: s, given: map[types.Object][]gift{}, wrapped: map[types.Object]ast.Expr{}, texts: map[ast.Expr]bool{}}
		ast.Inspect(s.Decl, c.readVariables)

		for n := range ast.Preorder(s.Decl) {
			switch n := n.(type) {
			case *ast.CallExpr:
				if format := c.sendsText(n); format != "" {
					pass.Reportf(n.Pos(), format, types.ExprString(n.Fun))
				}
			case *ast.BlockStmt:
				c.checkWrites(n.List)
			case *ast.CaseClause:
				c.checkWrites(n.Body)
			case *ast.CommClause:
				c.checkWrites(n.Body)
			}
		}
	})

	return nil, nil
}

type checker struct {
	pass  *analysis.Pass
	scope *httpreq.Scope
	// given holds what each variable is given, in the order of the code.
	given map[types.Object][]gift
	// wrapped holds the writer that each writer or encoder was made for: w for
	// enc := json.NewEncoder(w).
	wrapped map[types.Object]ast.Expr
	texts   map[ast.Expr]bool // what holdsNow said about a use
}

// gift is one value of a variable, or of a part of it. The value is nil when a call gives several.
type gift struct {
	stmt  ast.Stmt
	value ast.Expr
	adds  bool   // message += value
	part  string // p.Detail or m["error"], as the code writes it, and "" for all of p
}

func (c *checker) readVariables(n ast.Node) bool {
	switch n := n.(type) {
	case *ast.AssignStmt:
		c.readWrapper(n)
		c.give(n, n.Lhs, n.Rhs, n.Tok == token.ADD_ASSIGN)
	case *ast.DeclStmt:
		decl, _ := n.Decl.(*ast.GenDecl)
		for _, spec := range decl.Specs {
			if spec, ok := spec.(*ast.ValueSpec); ok && len(spec.Values) > 0 {
				names := make([]ast.Expr, len(spec.Names))
				for i, name := range spec.Names {
					names[i] = name
				}

				c.give(n, names, spec.Values, false)
			}
		}
	}

	return true
}

func (c *checker) give(stmt ast.Stmt, names, values []ast.Expr, adds bool) {
	for i, name := range names {
		v, part := c.partOf(name)
		if v == nil {
			continue
		}

		g := gift{stmt: stmt, adds: adds, part: part}
		if len(names) == len(values) {
			g.value = values[i]
		} else if typeutil.IsError(v.Type()) {
			g.value = values[0]
		}

		c.given[v] = append(c.given[v], g)
	}
}

// partOf returns the variable that e names or is a part of, and the part: p and "p.Detail". What
// answers a request, or holds one, is no text that goes out.
func (c *checker) partOf(e ast.Expr) (*types.Var, string) {
	if sel, ok := ast.Unparen(e).(*ast.SelectorExpr); ok && c.pass.TypesInfo.Selections[sel] != nil && c.pass.TypesInfo.Selections[sel].Kind() != types.FieldVal {
		return c.partOf(sel.X) // p.Detail.String
	}

	root := httpreq.Root(e)

	v := c.scope.Var(root)
	if v == nil || root == ast.Unparen(e) {
		return v, ""
	}

	if httpreq.IsRequest(v.Type()) || typeutil.HasMethod(v.Type(), "WriteHeader") {
		return nil, ""
	}

	return v, types.ExprString(e)
}

// readWrapper records the w of enc := json.NewEncoder(w).
func (c *checker) readWrapper(assign *ast.AssignStmt) {
	call, ok := ast.Unparen(assign.Rhs[0]).(*ast.CallExpr)
	if !ok || len(assign.Lhs) != 1 || len(call.Args) == 0 {
		return
	}

	fn := typeutil.CalleeFunc(c.pass.TypesInfo, call)
	if name := c.scope.Var(assign.Lhs[0]); name != nil && fn != nil && strings.HasPrefix(fn.Name(), "New") {
		c.wrapped[name] = call.Args[0]
	}
}

// sendsText returns the message for a call that answers with a 5xx status and an
// error's text, or "".
func (c *checker) sendsText(call *ast.CallExpr) string {
	fn := typeutil.CalleeFunc(c.pass.TypesInfo, call)

	switch {
	case typeutil.IsFunc(fn, connectV2, "NewError"), typeutil.IsFunc(fn, connectV2, "Errorf"):
		if c.isServerCode(call) && c.printsError(call, 2) {
			return connectMessage
		}
	case typeutil.IsFunc(fn, connectV1, "NewError"):
		if c.isServerCode(call) && len(call.Args) == 2 && c.isForeign(call.Args[1]) {
			return rpcMessage
		}
	case typeutil.IsFunc(fn, grpc, "New"), typeutil.IsFunc(fn, grpc, "Newf"),
		typeutil.IsFunc(fn, grpc, "Error"), typeutil.IsFunc(fn, grpc, "Errorf"):
		if c.isServerCode(call) && c.printsError(call, 2) {
			return rpcMessage
		}
	case c.sendsStatusAndText(call), c.answersByRouter(call, fn):
		return message
	}

	return ""
}

// isServerCode says whether an RPC's code is the server's own failure, as in the 5xx
// mapping of connecthttp's connectCodeToHTTP. gRPC has the same numbers.
func (c *checker) isServerCode(call *ast.CallExpr) bool {
	if len(call.Args) < 2 {
		return false
	}

	code := c.pass.TypesInfo.Types[call.Args[0]].Value
	if code == nil {
		return false
	}

	switch code.ExactString() {
	case "2", "4", "12", "13", "14", "15": // Unknown, DeadlineExceeded, Unimplemented, Internal, Unavailable, DataLoss
		return true
	}

	return false
}

// printsError says whether the call holds an error's text, or prints an error that
// stands at from or later.
func (c *checker) printsError(call *ast.CallExpr, from int) bool {
	return slices.ContainsFunc(call.Args, c.holdsErrorText) || len(call.Args) > from && slices.ContainsFunc(call.Args[from:], c.isError)
}

// sendsStatusAndText says whether the call gets a ResponseWriter, a 5xx status
// and an error's text: http.Error(w, err.Error(), 500), or fail(w, 500, err.Error()).
func (c *checker) sendsStatusAndText(call *ast.CallExpr) bool {
	return slices.ContainsFunc(call.Args, func(arg ast.Expr) bool {
		return typeutil.IsNamedType(c.pass.TypesInfo.TypeOf(arg), "net/http", "ResponseWriter")
	}) && slices.ContainsFunc(call.Args, c.isServerStatus) && slices.ContainsFunc(call.Args, c.holdsErrorText)
}

// answersByRouter says whether a router sends the text: c.String(500, err.Error()),
// c.Status(500).SendString(err.Error()), respond(c, 500, err.Error()) and
// echo.NewHTTPError(500, err).
func (c *checker) answersByRouter(call *ast.CallExpr, fn *types.Func) bool {
	if fn == nil || fn.Pkg() == nil || len(call.Args) == 0 {
		return false
	}

	if errorMakers[fn.Pkg().Path()] == fn.Name() {
		return c.isServerStatus(call.Args[0]) && c.printsError(call, 1)
	}

	sel, isMethod := ast.Unparen(call.Fun).(*ast.SelectorExpr)
	if isMethod && c.isContext(sel.X) {
		if status, ok := ast.Unparen(sel.X).(*ast.CallExpr); ok && len(status.Args) == 1 && c.isServerStatus(status.Args[0]) {
			return c.printsError(call, 1)
		}

		// The last arguments of Gin's String are printed. JSON writes an error as {}.
		return c.isServerStatus(call.Args[0]) && (slices.ContainsFunc(call.Args[1:], c.holdsErrorText) || fn.Name() == "String" && c.printsError(call, 2))
	}

	return !logs(call) && slices.ContainsFunc(call.Args, c.isContext) &&
		slices.ContainsFunc(call.Args, c.isServerStatus) && slices.ContainsFunc(call.Args, c.holdsErrorText)
}

// isContext reports a router's context, which answers a request as well as it holds one.
func (c *checker) isContext(e ast.Expr) bool {
	t := c.pass.TypesInfo.TypeOf(e)
	if !httpreq.IsRequest(t) {
		return false
	}

	return typeutil.HasMethod(t, "JSON")
}

// logs says whether the call's name is of a function that keeps what it gets.
func logs(call *ast.CallExpr) bool {
	return slices.ContainsFunc(typeutil.Words(types.ExprString(call.Fun)), func(word string) bool {
		switch word {
		case "audit", "log", "logger", "metrics", "record", "report", "slog", "span", "trace":
			return true
		}

		return false
	})
}

// checkWrites reports the writes of an error's text to a ResponseWriter that
// the same block gave a 5xx status.
func (c *checker) checkWrites(block []ast.Stmt) {
	for i, stmt := range block {
		writer := c.serverStatusWriter(stmt)
		if writer == nil {
			continue
		}

		for _, after := range block[i+1:] {
			ast.Inspect(after, func(n ast.Node) bool {
				call, ok := n.(*ast.CallExpr)
				if !ok {
					return true
				}

				if !c.uses(call, writer) || !c.isWriteOfText(call) || c.sendsText(call) != "" {
					return true
				}

				c.pass.Reportf(call.Pos(), message, types.ExprString(call.Fun))

				return false
			})
		}

		return
	}
}

// serverStatusWriter returns the w of w.WriteHeader(500).
func (c *checker) serverStatusWriter(stmt ast.Stmt) ast.Expr {
	expr, ok := stmt.(*ast.ExprStmt)
	if !ok {
		return nil
	}

	call, ok := expr.X.(*ast.CallExpr)
	if !ok || len(call.Args) != 1 || !c.isServerStatus(call.Args[0]) {
		return nil
	}

	sel, ok := call.Fun.(*ast.SelectorExpr)
	if !ok || sel.Sel.Name != "WriteHeader" {
		return nil
	}

	return sel.X
}

// uses says whether the call is one of the writer's own, or gets it or what
// was made for it. What a method of the writer returns is another value:
// w.Header().Get("X-Request-Id") in a log line writes nothing.
func (c *checker) uses(call *ast.CallExpr, writer ast.Expr) bool {
	isWriter := func(e ast.Expr) bool {
		if c.isSame(e, writer) {
			return true
		}

		v := c.scope.Var(e)

		return v != nil && c.wrapped[v] != nil && c.isSame(c.wrapped[v], writer)
	}

	if sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr); ok && isWriter(sel.X) {
		return true
	}

	found := false

	ast.Inspect(call, func(n ast.Node) bool {
		if sel, ok := n.(*ast.SelectorExpr); ok && isWriter(sel.X) {
			return false
		}

		e, ok := n.(ast.Expr)
		found = found || ok && isWriter(e)

		return !found
	})

	return found
}

// isSame says whether both name one variable, or one field of it: w, s.w.
func (c *checker) isSame(a, b ast.Expr) bool {
	a, b = ast.Unparen(a), ast.Unparen(b)

	if x, ok := a.(*ast.SelectorExpr); ok {
		y, ok := b.(*ast.SelectorExpr)

		return ok && x.Sel.Name == y.Sel.Name && c.isSame(x.X, y.X)
	}

	v := c.scope.Var(a)

	return v != nil && v == c.scope.Var(b)
}

func (c *checker) isWriteOfText(call *ast.CallExpr) bool {
	fn := typeutil.CalleeFunc(c.pass.TypesInfo, call)
	printsError := (typeutil.IsFunc(fn, "fmt", "Fprint") || typeutil.IsFunc(fn, "fmt", "Fprintf") || typeutil.IsFunc(fn, "fmt", "Fprintln")) &&
		slices.ContainsFunc(call.Args, c.isError)

	return printsError || slices.ContainsFunc(call.Args, c.holdsErrorText)
}

func (c *checker) isServerStatus(expr ast.Expr) bool {
	tv, ok := c.pass.TypesInfo.Types[expr]
	if !ok || tv.Value == nil {
		return false
	}

	code, exact := constant.Int64Val(constant.ToInt(tv.Value))

	return exact && code >= 500 && code <= 599
}

// isError says whether the value is an error that a call gave. The text of an ErrNotFound
// of a package is what its author wrote.
func (c *checker) isError(expr ast.Expr) bool {
	name, _ := ast.Unparen(expr).(*ast.Ident)
	if sel, ok := ast.Unparen(expr).(*ast.SelectorExpr); ok {
		name = sel.Sel
	}

	if v, ok := c.pass.TypesInfo.ObjectOf(name).(*types.Var); name != nil && ok && v.Pkg() != nil && v.Parent() == v.Pkg().Scope() {
		return false
	}

	return typeutil.IsError(c.pass.TypesInfo.TypeOf(expr))
}

func (c *checker) holdsErrorText(msg ast.Expr) bool {
	found := false

	ast.Inspect(msg, func(n ast.Node) bool {
		switch n := n.(type) {
		case *ast.Ident:
			found = found || c.isTextNow(n, c.scope.Var(n), "")
		case *ast.SelectorExpr, *ast.IndexExpr:
			e, _ := n.(ast.Expr)
			if v, part := c.partOf(e); v != nil {
				found = found || c.isTextNow(e, v, part)

				return false
			}
		case *ast.CallExpr:
			sel, isSel := n.Fun.(*ast.SelectorExpr)
			fn := typeutil.CalleeFunc(c.pass.TypesInfo, n)
			found = found || isSel && sel.Sel.Name == "Error" && len(n.Args) == 0 && c.isError(sel.X) ||
				(typeutil.IsFunc(fn, "fmt", "Sprint") || typeutil.IsFunc(fn, "fmt", "Sprintf") || typeutil.IsFunc(fn, "fmt", "Sprintln")) &&
					slices.ContainsFunc(n.Args, c.isError)
		}

		return !found
	})

	return found
}

// isTextNow says whether the variable, or this part of it, holds an error's text where it is used.
func (c *checker) isTextNow(use ast.Expr, v *types.Var, part string) bool {
	if v == nil || typeutil.IsError(v.Type()) || len(c.given[v]) == 0 {
		return false
	}

	is, isKnown := c.texts[use]
	if !isKnown {
		is = slices.ContainsFunc(c.now(use, part, c.given[v]), c.holdsErrorText)
		c.texts[use] = is
	}

	return is
}

// now returns the values that a variable can have at use, or a part of it: each one given
// on a way there, but for those that another took the place of.
func (c *checker) now(use ast.Expr, part string, given []gift) []ast.Expr {
	var (
		values   []ast.Expr
		replaced []string // the parts that a later value took the place of
	)

	for _, g := range slices.Backward(given) {
		isElsewhere := g.part != "" && (slices.Contains(replaced, g.part) || part != "" && !httpreq.Overlap(g.part, part))
		if use.Pos() < g.stmt.End() || !c.scope.Together(g.stmt, use) || isElsewhere {
			continue
		}

		if g.value != nil {
			values = append(values, g.value)
		}

		if g.adds || !c.scope.IsBefore(g.stmt, use) {
			continue
		}

		if g.part == "" || g.part == part {
			break
		}

		replaced = append(replaced, g.part)
	}

	return values
}

// isForeign says whether an error can say more than this package wrote: it comes
// from a caller or a call, and not from errors.New("save failed").
func (c *checker) isForeign(err ast.Expr) bool {
	err = ast.Unparen(err)

	switch e := err.(type) {
	case *ast.CallExpr:
		fn := typeutil.CalleeFunc(c.pass.TypesInfo, e)
		if slices.ContainsFunc(e.Args, func(arg ast.Expr) bool { return c.holdsErrorText(arg) || c.isError(arg) && c.isForeign(arg) }) {
			return true
		}

		// A function that makes an error writes its text: errors.New, fmt.Errorf, newPublicError.
		return fn != nil && !typeutil.IsFunc(fn, "fmt", "Errorf") && !strings.HasPrefix(strings.ToLower(fn.Name()), "new")
	case *ast.Ident:
		v := c.scope.Var(e)
		if v == nil || v.Pkg() != nil && v.Parent() == v.Pkg().Scope() {
			return false
		}

		if len(c.given[v]) == 0 {
			return true
		}

		return slices.ContainsFunc(c.now(e, "", c.given[v]), c.isForeign)
	}

	return false
}
