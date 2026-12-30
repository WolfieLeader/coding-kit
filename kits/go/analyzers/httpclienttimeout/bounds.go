package httpclienttimeout

import (
	"go/ast"
	"go/token"
	"go/types"
	"slices"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// transportLimits are the fields of an http.Transport that end a wait, or can.
var transportLimits = []string{
	"Dial", "DialContext", "DialTLS", "DialTLSContext", "ExpectContinueTimeout", "ResponseHeaderTimeout", "TLSHandshakeTimeout",
}

// isOpenTransport reports http.Transport{TLSClientConfig: cfg}, which has no limit.
func (c *checker) isOpenTransport(lit *ast.CompositeLit) bool {
	return typeutil.IsNamedType(c.info.TypeOf(lit), "net/http", "Transport") && !slices.ContainsFunc(lit.Elts, func(e ast.Expr) bool {
		field, ok := e.(*ast.KeyValueExpr)

		return ok && slices.Contains(transportLimits, types.ExprString(field.Key))
	})
}

// openTransports returns the variables that hold such a transport and nothing else, when no code sets a limit on it
// or hands it to a function that may.
func (c *checker) openTransports() map[types.Object]bool {
	open := map[types.Object]bool{}

	c.eachValue(func(name, value ast.Expr) {
		id, ok := ast.Unparen(name).(*ast.Ident)
		if !ok {
			return
		}

		if addr, ok := ast.Unparen(value).(*ast.UnaryExpr); ok && addr.Op == token.AND {
			value = addr.X
		}

		lit, isLit := ast.Unparen(value).(*ast.CompositeLit)
		obj := c.info.ObjectOf(id)
		_, isKnown := open[obj]
		open[obj] = isLit && c.isOpenTransport(lit) && !isKnown
	})

	for _, f := range c.pass.Files {
		ast.Inspect(f, func(n ast.Node) bool {
			switch n := n.(type) {
			case *ast.AssignStmt:
				for _, to := range n.Lhs {
					if sel, ok := ast.Unparen(to).(*ast.SelectorExpr); ok && slices.Contains(transportLimits, sel.Sel.Name) {
						delete(open, clientVar(c.info, sel.X))
					}
				}
			case *ast.CallExpr:
				for _, arg := range n.Args {
					delete(open, clientVar(c.info, arg))
				}
			}

			return true
		})
	}

	return open
}

// eachValue calls visit for each value in the package that gets a name: name = value, var name = value.
func (c *checker) eachValue(visit func(name, value ast.Expr)) {
	for _, f := range c.pass.Files {
		ast.Inspect(f, func(n ast.Node) bool {
			switch n := n.(type) {
			case *ast.AssignStmt:
				if len(n.Lhs) == len(n.Rhs) {
					for i, name := range n.Lhs {
						visit(name, n.Rhs[i])
					}
				}
			case *ast.ValueSpec:
				if len(n.Names) == len(n.Values) {
					for i, name := range n.Names {
						visit(name, n.Values[i])
					}
				}
			}

			return true
		})
	}
}

// recordPrototypes records the clients that nothing uses but to copy them, when each copy gets a limit:
// c := prototype; c.Timeout = limit.
func (c *checker) recordPrototypes() {
	copies := map[types.Object]int{}

	c.eachValue(func(name, value ast.Expr) {
		if star, ok := ast.Unparen(value).(*ast.StarExpr); ok {
			value = star.X
		}

		from, ok := clientVar(c.info, value).(*types.Var)
		if _, isIdent := ast.Unparen(value).(*ast.Ident); isIdent && ok && typeutil.IsNamedOrPtr(from.Type(), "net/http", "Client") &&
			c.configured[clientVar(c.info, name)] {
			copies[from]++
		}
	})

	if len(copies) == 0 {
		return
	}

	for _, obj := range c.info.Uses {
		if _, ok := copies[obj]; ok {
			copies[obj]--
		}
	}

	for obj, left := range copies {
		if left == 0 && !(obj.Exported() && obj.Parent() == c.pass.Pkg.Scope()) {
			c.configured[obj] = true
		}
	}
}

// sends counts the requests of a client, with a deadline and without.
type sends struct{ bounded, open int }

// deadlines follows the contexts of one function to the clients that it makes.
type deadlines struct {
	*checker
	bounded map[types.Object]bool // the contexts and requests that have a deadline, here
	clients map[types.Object]*sends
}

// recordDeadline records the local clients of fn that send each request with a deadline in its context, or that a
// call takes together with such a context.
func (c *checker) recordDeadline(fn *ast.FuncDecl) {
	d := &deadlines{checker: c, bounded: map[types.Object]bool{}, clients: map[types.Object]*sends{}}

	ast.Inspect(fn, func(n ast.Node) bool {
		switch n := n.(type) {
		case *ast.Ident:
			if obj := c.info.Defs[n]; obj != nil && typeutil.IsNamedOrPtr(obj.Type(), "net/http", "Client") {
				d.clients[obj] = &sends{}
			}
		case *ast.AssignStmt:
			for i, name := range n.Lhs {
				d.assign(clientVar(c.info, name), n.Rhs[min(i, len(n.Rhs)-1)])
			}
		case *ast.CallExpr:
			d.call(n)
		}

		return true
	})

	for obj, sent := range d.clients {
		if sent.bounded > 0 && sent.open == 0 {
			c.configured[obj] = true
		}
	}
}

func (d *deadlines) assign(obj types.Object, value ast.Expr) {
	if obj != nil && (typeutil.IsNamedType(obj.Type(), "context", "Context") || typeutil.IsNamedOrPtr(obj.Type(), "net/http", "Request")) {
		d.bounded[obj] = d.hasDeadline(value)
	}
}

// hasDeadline reports a value made with a deadline, or of something that has one: req.WithContext(ctx).
func (d *deadlines) hasDeadline(value ast.Expr) bool {
	return makesDeadline(d.info, value) || slices.ContainsFunc(variables(d.info, value), func(obj types.Object) bool { return d.bounded[obj] })
}

func (d *deadlines) call(call *ast.CallExpr) {
	isBounded := slices.ContainsFunc(call.Args, d.hasDeadline)
	isSend := isSend(typeutil.CalleeFunc(d.info, call))

	for _, obj := range variables(d.info, call) {
		if sent := d.clients[obj]; sent != nil && isBounded {
			sent.bounded++
		} else if sent != nil && isSend {
			sent.open++
		}
	}

	if isBounded {
		for _, client := range newClients(d.info, call) {
			d.inline[client] = true
		}
	}
}

// makesDeadline reports a value that a function of context makes with a deadline.
func makesDeadline(info *types.Info, value ast.Expr) bool {
	call, _ := ast.Unparen(value).(*ast.CallExpr)
	fn := typeutil.CalleeFunc(info, call)

	return slices.ContainsFunc([]string{"WithTimeout", "WithDeadline", "WithTimeoutCause", "WithDeadlineCause"}, func(name string) bool {
		return typeutil.IsFunc(fn, "context", name)
	})
}

// isSend matches the methods of a client that send a request.
func isSend(fn *types.Func) bool {
	return slices.ContainsFunc([]string{"Do", "Get", "Head", "Post", "PostForm"}, func(name string) bool {
		return typeutil.IsMethod(fn, "net/http", "Client", name)
	})
}

// isFallback reports a client that stands in for one that is nil, when each request goes out with a context of the
// caller: those of the function, or those of the package when the function makes none.
func (c *checker) isFallback(stack []ast.Node) bool {
	if !slices.ContainsFunc(stack, func(n ast.Node) bool {
		cond, ok := n.(*ast.IfStmt)

		return ok && c.asksNilClient(cond.Cond)
	}) {
		return false
	}

	// The file is the first of the stack, and the function the second.
	withContext, without := c.requests(stack[1])
	if withContext+without == 0 {
		for _, f := range c.pass.Files {
			if typeutil.IsTestFile(c.pass, f) {
				continue
			}

			with, open := c.requests(f)
			withContext, without = withContext+with, without+open
		}
	}

	return withContext > 0 && without == 0
}

// asksNilClient reports client == nil.
func (c *checker) asksNilClient(cond ast.Expr) bool {
	b, ok := ast.Unparen(cond).(*ast.BinaryExpr)

	return ok && b.Op == token.EQL && c.info.Types[b.Y].IsNil() && typeutil.IsNamedOrPtr(c.info.TypeOf(b.X), "net/http", "Client")
}

// requests counts the requests that n makes with a context it was given, and without one.
func (c *checker) requests(n ast.Node) (withContext, without int) {
	roots := map[types.Object]bool{}

	for n := range ast.Preorder(n) {
		switch n := n.(type) {
		case *ast.AssignStmt:
			if call, ok := ast.Unparen(n.Rhs[0]).(*ast.CallExpr); ok && typeutil.IsContextRoot(c.info, call) {
				roots[clientVar(c.info, n.Lhs[0])] = true
			}
		case *ast.CallExpr:
			fn := typeutil.CalleeFunc(c.info, n)

			switch {
			case typeutil.IsFunc(fn, "net/http", "NewRequestWithContext") && len(n.Args) > 0:
				call, _ := ast.Unparen(n.Args[0]).(*ast.CallExpr)
				if typeutil.IsContextRoot(c.info, call) || roots[clientVar(c.info, n.Args[0])] {
					without++
				} else {
					withContext++
				}
			case typeutil.IsFunc(fn, "net/http", "NewRequest"), isSend(fn) && fn.Name() != "Do":
				without++
			}
		}
	}

	return withContext, without
}

// newClients returns the clients that n makes, outside of a function in it.
func newClients(info *types.Info, n ast.Node) []ast.Node {
	var out []ast.Node

	ast.Inspect(n, func(n ast.Node) bool {
		switch n := n.(type) {
		case *ast.FuncLit:
			return false
		case *ast.CompositeLit:
			if typeutil.IsNamedOrPtr(info.TypeOf(n), "net/http", "Client") {
				out = append(out, n)
			}
		case *ast.CallExpr:
			if isNew(info, n) {
				out = append(out, n)
			}
		}

		return true
	})

	return out
}

// variables returns the variables in n, outside of a function in it: client in
// dial(ctx, &Options{Client: &client}).
func variables(info *types.Info, n ast.Node) []types.Object {
	var out []types.Object

	ast.Inspect(n, func(n ast.Node) bool {
		if id, ok := n.(*ast.Ident); ok {
			out = append(out, info.Uses[id])
		}

		_, isFunc := n.(*ast.FuncLit)

		return !isFunc
	})

	return out
}
