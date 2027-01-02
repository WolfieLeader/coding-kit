package boundedio

import (
	"go/ast"
	"go/types"
	"regexp"
	"slices"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/ast/edge"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

var (
	echoPackage = regexp.MustCompile(`^github\.com/labstack/echo/v\d+$`)
	echoLimits  = regexp.MustCompile(`^github\.com/labstack/echo/v\d+/middleware$`)
	// serves names a method of a router that answers requests, or hands on what does: e.Start(":8080"), r.Run().
	serves = regexp.MustCompile(`^(?:Handler$|ServeHTTP$|Listen|Run|Serve|Start)`)
)

// registrations says which handlers get every request with a limit, by the places that register them.
type registrations struct {
	pass *analysis.Pass
	root inspector.Cursor
	// decls holds the package's own functions, and places each expression that names one of its functions, types or variables.
	decls  map[types.Object]*ast.FuncDecl
	places map[types.Object][]inspector.Cursor
	// asked holds the objects whose places are being read, because a handler can name itself.
	asked map[types.Object]bool
}

func findRegistrations(pass *analysis.Pass, files []*ast.File) *registrations {
	r := &registrations{
		pass: pass, root: inspector.New(files).Root(),
		decls: map[types.Object]*ast.FuncDecl{}, places: map[types.Object][]inspector.Cursor{}, asked: map[types.Object]bool{},
	}

	for cur := range r.root.Preorder((*ast.FuncDecl)(nil), (*ast.Ident)(nil)) {
		switch n := cur.Node().(type) {
		case *ast.FuncDecl:
			r.decls[pass.TypesInfo.Defs[n.Name]] = n
		case *ast.Ident:
			if obj := pass.TypesInfo.Uses[n]; obj != nil && obj.Pkg() == pass.Pkg {
				r.places[obj] = append(r.places[obj], whole(cur))
			}
		}
	}

	return r
}

// whole returns the s.upload around upload.
func whole(cur inspector.Cursor) inspector.Cursor {
	for cur.ParentEdgeKind() == edge.SelectorExpr_Sel || cur.ParentEdgeKind() == edge.ParenExpr_X {
		cur = cur.Parent()
	}

	return cur
}

// limit reports a read in a handler that is only registered behind a limit.
func (r *registrations) limit(read ast.Node) bool {
	at, _ := r.root.FindNode(read)

	for fn := range at.Enclosing((*ast.FuncDecl)(nil), (*ast.FuncLit)(nil)) {
		decl, isDecl := fn.Node().(*ast.FuncDecl)
		if isDecl && r.isAlwaysBehind(r.handler(decl)) || !isDecl && r.isBehind(fn) {
			return true
		}
	}

	return false
}

// handler returns what a registration names: the function, and the type of a ServeHTTP.
func (r *registrations) handler(fn *ast.FuncDecl) types.Object {
	obj := r.pass.TypesInfo.Defs[fn.Name]

	if fn.Recv == nil || fn.Name.Name != "ServeHTTP" {
		return obj
	}

	recv := fn.Recv.List[0].Type
	if ptr, ok := recv.(*ast.StarExpr); ok {
		recv = ptr.X
	}

	return r.pass.TypesInfo.Uses[typeutil.UsedIdent(recv)]
}

// isAlwaysBehind says whether each place that hands obj on does so behind a limit. Another package can have a
// place of its own for what it can name.
func (r *registrations) isAlwaysBehind(obj types.Object) bool {
	if r.asked[obj] || r.isForOthers(obj) {
		return false
	}

	r.asked[obj] = true
	defer delete(r.asked, obj)

	given := slices.DeleteFunc(slices.Clone(r.places[obj]), handsNothingOn)

	return len(given) > 0 && !slices.ContainsFunc(given, func(at inspector.Cursor) bool { return !r.isBehind(at) })
}

// isForOthers reports what another package can name: files.Upload, files.Photo{}, api.Mux and api.Upload of an exported API.
func (r *registrations) isForOthers(obj types.Object) bool {
	if !obj.Exported() || r.pass.Pkg.Name() == "main" {
		return false
	}

	if fn, ok := obj.(*types.Func); ok && fn.Signature().Recv() != nil {
		return ast.IsExported(typeutil.TypeName(fn.Signature().Recv().Type()))
	}

	v, isVar := obj.(*types.Var)

	return obj.Parent() == r.pass.Pkg.Scope() || isVar && v.IsField()
}

// handsNothingOn reports the mux of mux.HandleFunc("/", f), and the type of a method's receiver. That of mux.ServeHTTP
// and e.Start(":8080") is one that answers.
func handsNothingOn(at inspector.Cursor) bool {
	if at.ParentEdgeKind() == edge.StarExpr_X {
		at = at.Parent()
	}

	field := at.Parent()
	sel, isMethod := field.Node().(*ast.SelectorExpr)

	return isMethod && !serves.MatchString(sel.Sel.Name) && field.ParentEdgeKind() == edge.CallExpr_Fun ||
		at.ParentEdgeKind() == edge.Field_Type && field.Parent().ParentEdgeKind() == edge.FuncDecl_Recv
}

// isBehind says whether a limit stands before the handler, or the mux, at this place.
func (r *registrations) isBehind(at inspector.Cursor) bool {
	for {
		kind, i := at.ParentEdge()
		at = at.Parent()

		switch kind {
		case edge.CompositeLit_Type, edge.UnaryExpr_X, edge.ParenExpr_X: // the avatar of &avatar{}
		case edge.CallExpr_Args:
			call, _ := at.Node().(*ast.CallExpr)
			if r.limits(call, i) || r.isOnLimitedRouter(call, at) {
				return true
			}

			if !r.isHandler(call) { // logging(upload) is upload still
				return false
			}
		case edge.CallExpr_Fun: // next(w, r), and no read(r): the next caller of a helper can forget the limit
			call, _ := at.Node().(*ast.CallExpr)

			return typeutil.CalleeFunc(r.pass.TypesInfo, call) == nil && r.isAfterLimit(at)
		case edge.SelectorExpr_X: // the next of a call of ServeHTTP
			return at.ParentEdgeKind() == edge.CallExpr_Fun && r.isAfterLimit(at.Parent())
		default:
			return false
		}
	}
}

func (r *registrations) isHandler(e ast.Expr) bool {
	t := r.pass.TypesInfo.TypeOf(e)
	sig, isFunc := typeutil.Under[*types.Signature](t)

	return t != nil && typeutil.HasMethod(t, "ServeHTTP") || isFunc && sig.Params().Len() > 0 && httpreq.IsRequest(sig.Params().At(sig.Params().Len()-1).Type())
}

// limits says whether a call puts a limit before its argument i. Echo takes its middleware after the handler, and Gin before it.
func (r *registrations) limits(call *ast.CallExpr, i int) bool {
	fn := typeutil.CalleeFunc(r.pass.TypesInfo, call)

	switch {
	case typeutil.IsFunc(fn, "net/http", "MaxBytesHandler"):
		return i == 0
	case isOf(fn, echoPackage):
		return slices.ContainsFunc(call.Args[i+1:], r.isLimit)
	case fn != nil && fn.Pkg() != nil && fn.Pkg().Path() == "github.com/gin-gonic/gin":
		return slices.ContainsFunc(call.Args[:i], r.isLimit)
	}

	sig, _ := r.function(call.Fun)

	return sig != nil && i < sig.Params().Len() && r.isAlwaysBehind(sig.Params().At(i))
}

func isOf(fn *types.Func, path *regexp.Regexp) bool {
	return fn != nil && fn.Pkg() != nil && path.MatchString(fn.Pkg().Path())
}

// function returns the type and the body of a function of the package, of a literal, and of the literal that limit(n) returns.
func (r *registrations) function(e ast.Expr) (*types.Signature, *ast.BlockStmt) {
	info := r.pass.TypesInfo

	switch e := ast.Unparen(e).(type) {
	case *ast.FuncLit:
		sig, _ := info.TypeOf(e).(*types.Signature)

		return sig, e.Body
	case *ast.CallExpr:
		if info.Types[e.Fun].IsType() {
			return r.function(e.Args[0])
		}

		if _, body := r.function(e.Fun); body != nil && len(body.List) == 1 {
			if ret, ok := body.List[0].(*ast.ReturnStmt); ok && len(ret.Results) == 1 {
				return r.function(ret.Results[0])
			}
		}
	case *ast.Ident, *ast.SelectorExpr:
		if fn, ok := info.Uses[typeutil.UsedIdent(e)].(*types.Func); ok && r.decls[fn] != nil {
			return fn.Signature(), r.decls[fn].Body
		}
	}

	return nil, nil
}

// isLimit reports a middleware that limits what comes after it: Echo's own, or one of the package.
func (r *registrations) isLimit(middleware ast.Expr) bool {
	if call, ok := ast.Unparen(middleware).(*ast.CallExpr); ok {
		if fn := typeutil.CalleeFunc(r.pass.TypesInfo, call); isOf(fn, echoLimits) && fn.Name() == "BodyLimit" {
			return true
		}
	}

	sig, body := r.function(middleware)
	if sig == nil || sig.Params().Len() != 1 {
		return false
	}

	next := sig.Params().At(0)
	if !typeutil.IsNamedOrPtr(next.Type(), "github.com/gin-gonic/gin", "Context") {
		return r.isAlwaysBehind(next)
	}

	// Gin runs what comes next by itself, so nothing may leave before the limit, or run the next one by c.Next().
	at := slices.IndexFunc(body.List, func(stmt ast.Stmt) bool { return r.limitsBody(stmt, next) })

	return at >= 0 && !slices.ContainsFunc(body.List[:at], func(stmt ast.Stmt) bool {
		for n := range ast.Preorder(stmt) {
			call, isCall := n.(*ast.CallExpr)
			if _, leaves := n.(*ast.ReturnStmt); leaves || isCall &&
				typeutil.IsMethod(typeutil.CalleeFunc(r.pass.TypesInfo, call), "github.com/gin-gonic/gin", "Context", "Next") {
				return true
			}
		}

		return false
	})
}

// limitsBody reports r.Body = http.MaxBytesReader(w, r.Body, n).
func (r *registrations) limitsBody(stmt ast.Stmt, req types.Object) bool {
	assign, ok := stmt.(*ast.AssignStmt)

	return ok && len(assign.Lhs) == 1 && requestBodyOwner(r.pass.TypesInfo, assign.Lhs[0]) == req && isBoundingCall(r.pass.TypesInfo, assign.Rhs[0])
}

// isAfterLimit says whether the function around next(w, r) has limited the body of that r before.
func (r *registrations) isAfterLimit(at inspector.Cursor) bool {
	call, _ := at.Node().(*ast.CallExpr)
	if len(call.Args) == 0 {
		return false
	}

	req := ast.Unparen(call.Args[len(call.Args)-1])
	if copied, ok := req.(*ast.CallExpr); ok && typeutil.IsMethod(typeutil.CalleeFunc(r.pass.TypesInfo, copied), "net/http", "Request", "WithContext") {
		if sel, ok := ast.Unparen(copied.Fun).(*ast.SelectorExpr); ok {
			req = sel.X
		}
	}

	owner := requestOwner(r.pass.TypesInfo, req)

	return owner != nil && slices.ContainsFunc(blocksAround(at), func(block *ast.BlockStmt) bool {
		return slices.ContainsFunc(block.List, func(stmt ast.Stmt) bool { return stmt.End() < call.Pos() && r.limitsBody(stmt, owner) })
	})
}

// blocksAround returns the blocks that a call stands in: what comes before it in one of them has run.
func blocksAround(at inspector.Cursor) []*ast.BlockStmt {
	var blocks []*ast.BlockStmt

	for block := range at.Enclosing((*ast.BlockStmt)(nil)) {
		n, _ := block.Node().(*ast.BlockStmt)
		blocks = append(blocks, n)
	}

	return blocks
}

// isOnLimitedRouter reports the POST of a router that has a limit: e.Use(limit), e.Group("/files", limit), or limit(mux).
func (r *registrations) isOnLimitedRouter(call *ast.CallExpr, at inspector.Cursor) bool {
	method, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr)
	if !ok {
		return false
	}

	if from, ok := ast.Unparen(method.X).(*ast.CallExpr); ok {
		return r.isLimitedGroup(from, at)
	}

	router, ok := r.pass.TypesInfo.Uses[typeutil.UsedIdent(method.X)].(*types.Var)
	if !ok || slices.ContainsFunc(r.places[router], func(at inspector.Cursor) bool { return at.ParentEdgeKind() == edge.AssignStmt_Lhs }) {
		return false
	}

	return r.isAlwaysBehind(router) || r.usesLimit(router, at) || r.isLimitedGroup(r.madeBy(router))
}

// isLimitedGroup reports e.Group("/files", limit), and a group of a router that has a limit by then.
func (r *registrations) isLimitedGroup(call *ast.CallExpr, at inspector.Cursor) bool {
	fn := typeutil.CalleeFunc(r.pass.TypesInfo, call)

	return fn != nil && (fn.Name() == "Group" || fn.Name() == "With") && (slices.ContainsFunc(call.Args, r.isLimit) || r.isOnLimitedRouter(call, at))
}

// usesLimit says whether router.Use(limit) has run before at.
func (r *registrations) usesLimit(router *types.Var, at inspector.Cursor) bool {
	return slices.ContainsFunc(blocksAround(at), func(block *ast.BlockStmt) bool {
		return slices.ContainsFunc(block.List, func(stmt ast.Stmt) bool {
			use, _ := stmt.(*ast.ExprStmt)
			if use == nil || use.End() > at.Node().Pos() {
				return false
			}

			call, _ := use.X.(*ast.CallExpr)
			if call == nil {
				return false
			}

			method, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr)

			return ok && method.Sel.Name == "Use" && r.pass.TypesInfo.Uses[typeutil.UsedIdent(method.X)] == router && slices.ContainsFunc(call.Args, r.isLimit)
		})
	})
}

// madeBy returns the call that a variable was declared with.
func (r *registrations) madeBy(v *types.Var) (*ast.CallExpr, inspector.Cursor) {
	at, ok := r.root.FindByPos(v.Pos(), v.Pos()+1)
	if !ok {
		return nil, at
	}

	kind, i := at.ParentEdge()
	assign, _ := at.Parent().Node().(*ast.AssignStmt)

	if kind != edge.AssignStmt_Lhs || len(assign.Lhs) != len(assign.Rhs) {
		return nil, at
	}

	call, _ := assign.Rhs[i].(*ast.CallExpr)

	return call, at
}
