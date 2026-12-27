// Package httperrortext reports an error's text sent with a constant 5xx
// status. A server error comes from below the handler: a database, a file, an
// upstream call. Its text can name hosts, users, file paths, SQL or secrets,
// and the client did nothing to cause it. Log the error and send
// http.StatusText(code).
//
// Three ways of sending it count: http.Error, a function that gets the
// ResponseWriter, the status and the text, and any write to the ResponseWriter
// after its WriteHeader in the same block.
//
// The message counts as an error's text when it holds x.Error() on an error,
// an error passed to fmt's Sprint or Fprint functions, or a variable that is
// only ever given such a text. A 4xx status is not reported: it names the
// caller's own mistake, such as a body that failed to decode. Nor is a status
// known only at run time. In a cli (typeutil.RoleEnv) nothing is: its server
// answers the person who started the program, and they need to read what failed.
package httperrortext

import (
	"go/ast"
	"go/constant"
	"go/types"
	"slices"
	"strings"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports an error's text sent to the client with a 5xx status.
var Analyzer = &analysis.Analyzer{
	Name:     "httperrortext",
	Doc:      "report an error's text sent to the client with a 5xx status; log the error and send http.StatusText(code)",
	Requires: []*analysis.Analyzer{inspect.Analyzer},
	Run:      run,
}

const connectPath = "connectrpc.com/connect/v2"

const message = "%s sends the error's text to the client with a 5xx status, " +
	"and it can name hosts, users, paths, SQL or secrets: log the error and send http.StatusText(code)"

func run(pass *analysis.Pass) (any, error) {
	if typeutil.Role() == "cli" {
		return nil, nil
	}

	c := &checker{pass: pass}

	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		nodes := []ast.Node{(*ast.File)(nil), (*ast.CallExpr)(nil), (*ast.BlockStmt)(nil), (*ast.CaseClause)(nil), (*ast.CommClause)(nil)}

		insp.WithStack(nodes, func(n ast.Node, push bool, _ []ast.Node) bool {
			if !push {
				return false
			}

			switch n := n.(type) {
			case *ast.File:
				if !typeutil.ImportsPath(n, "net/http") && !typeutil.ImportsPath(n, connectPath) || typeutil.IsGenerated(n) || typeutil.IsTestFile(pass, n) {
					return false
				}

				c.readVariables(n)
			case *ast.CallExpr:
				if c.sendsConnectError(n) {
					pass.Reportf(n.Pos(), "%s sends the error's text to the client: send a public message and attach the error with WithCause", types.ExprString(n.Fun))
				} else if c.sendsStatusAndText(n) {
					pass.Reportf(n.Pos(), message, types.ExprString(n.Fun))
				}
			case *ast.BlockStmt:
				c.checkWrites(n.List)
			case *ast.CaseClause:
				c.checkWrites(n.Body)
			case *ast.CommClause:
				c.checkWrites(n.Body)
			}

			return true
		})
	})
}

type checker struct {
	pass *analysis.Pass
	// texts holds each variable of the file that is given a value, and whether
	// every value is an error's text.
	texts map[types.Object]bool
	// wrapped holds the variable that each writer or encoder was made for: w for
	// enc := json.NewEncoder(w).
	wrapped map[types.Object]types.Object
}

func (c *checker) readVariables(file *ast.File) {
	c.texts = map[types.Object]bool{}
	c.wrapped = map[types.Object]types.Object{}

	set := func(name ast.Expr, value func() bool) {
		id, ok := name.(*ast.Ident)
		if !ok {
			return
		}

		obj := c.pass.TypesInfo.ObjectOf(id)
		before, given := c.texts[obj]
		c.texts[obj] = value() && (before || !given)
	}

	ast.Inspect(file, func(n ast.Node) bool {
		switch n := n.(type) {
		case *ast.AssignStmt:
			c.readWrapper(n)

			for i, name := range n.Lhs {
				set(name, func() bool { return len(n.Lhs) == len(n.Rhs) && c.holdsErrorText(n.Rhs[i]) })
			}
		case *ast.ValueSpec:
			for i, name := range n.Names {
				if len(n.Values) > 0 {
					set(name, func() bool { return len(n.Names) == len(n.Values) && c.holdsErrorText(n.Values[i]) })
				}
			}
		}

		return true
	})
}

// readWrapper records the w of enc := json.NewEncoder(w).
func (c *checker) readWrapper(assign *ast.AssignStmt) {
	call, ok := ast.Unparen(assign.Rhs[0]).(*ast.CallExpr)
	if !ok || len(assign.Lhs) != 1 || len(call.Args) == 0 {
		return
	}

	fn := typeutil.CalleeFunc(c.pass.TypesInfo, call)
	name, isName := assign.Lhs[0].(*ast.Ident)
	writer, isWriter := ast.Unparen(call.Args[0]).(*ast.Ident)

	if isName && isWriter && fn != nil && strings.HasPrefix(fn.Name(), "New") {
		c.wrapped[c.pass.TypesInfo.ObjectOf(name)] = c.pass.TypesInfo.Uses[writer]
	}
}

// sendsConnectError follows the 5xx mapping in connecthttp's connectCodeToHTTP.
func (c *checker) sendsConnectError(call *ast.CallExpr) bool {
	if len(call.Args) < 2 {
		return false
	}
	info := c.pass.TypesInfo
	fn := typeutil.CalleeFunc(info, call)
	if !typeutil.IsFunc(fn, connectPath, "NewError") && !typeutil.IsFunc(fn, connectPath, "Errorf") {
		return false
	}
	code := info.Types[call.Args[0]].Value
	if code == nil {
		return false
	}
	switch code.ExactString() {
	case "2", "4", "12", "13", "14", "15": // Unknown, DeadlineExceeded, Unimplemented, Internal, Unavailable, DataLoss
		return slices.ContainsFunc(call.Args[1:], c.holdsErrorText) || slices.ContainsFunc(call.Args[2:], c.isError)
	}
	return false
}

// sendsStatusAndText says whether the call gets a ResponseWriter, a 5xx status
// and an error's text: http.Error(w, err.Error(), 500), or fail(w, 500, err.Error()).
func (c *checker) sendsStatusAndText(call *ast.CallExpr) bool {
	info := c.pass.TypesInfo

	return slices.ContainsFunc(call.Args, func(arg ast.Expr) bool { return typeutil.IsNamedType(info.TypeOf(arg), "net/http", "ResponseWriter") }) &&
		slices.ContainsFunc(call.Args, func(arg ast.Expr) bool { return isServerStatus(info, arg) }) &&
		slices.ContainsFunc(call.Args, c.holdsErrorText)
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

				if !c.uses(call, writer) || !c.isWriteOfText(call) || c.sendsStatusAndText(call) {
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
func (c *checker) serverStatusWriter(stmt ast.Stmt) types.Object {
	expr, ok := stmt.(*ast.ExprStmt)
	if !ok {
		return nil
	}

	call, ok := expr.X.(*ast.CallExpr)
	if !ok || len(call.Args) != 1 || !isServerStatus(c.pass.TypesInfo, call.Args[0]) {
		return nil
	}

	sel, ok := call.Fun.(*ast.SelectorExpr)
	if !ok || sel.Sel.Name != "WriteHeader" {
		return nil
	}

	id, ok := sel.X.(*ast.Ident)
	if !ok {
		return nil
	}

	return c.pass.TypesInfo.Uses[id]
}

// uses says whether the call is one of the writer's own, or gets it or what
// was made for it. What a method of the writer returns is another value:
// w.Header().Get("X-Request-Id") in a log line writes nothing.
func (c *checker) uses(call *ast.CallExpr, writer types.Object) bool {
	isWriter := func(e ast.Expr) bool {
		id, ok := ast.Unparen(e).(*ast.Ident)
		if !ok {
			return false
		}
		obj := c.pass.TypesInfo.Uses[id]

		return obj == writer || c.wrapped[obj] == writer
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

func (c *checker) isWriteOfText(call *ast.CallExpr) bool {
	fn := typeutil.CalleeFunc(c.pass.TypesInfo, call)
	printsError := (typeutil.IsFunc(fn, "fmt", "Fprint") || typeutil.IsFunc(fn, "fmt", "Fprintf") || typeutil.IsFunc(fn, "fmt", "Fprintln")) &&
		slices.ContainsFunc(call.Args, c.isError)

	return printsError || slices.ContainsFunc(call.Args, c.holdsErrorText)
}

func isServerStatus(info *types.Info, expr ast.Expr) bool {
	tv, ok := info.Types[expr]
	if !ok || tv.Value == nil {
		return false
	}
	code, exact := constant.Int64Val(constant.ToInt(tv.Value))

	return exact && code >= 500 && code <= 599
}

func (c *checker) isError(expr ast.Expr) bool {
	return typeutil.IsError(c.pass.TypesInfo.TypeOf(expr))
}

func (c *checker) holdsErrorText(msg ast.Expr) bool {
	found := false

	ast.Inspect(msg, func(n ast.Node) bool {
		switch n := n.(type) {
		case *ast.Ident:
			found = found || c.texts[c.pass.TypesInfo.Uses[n]]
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
