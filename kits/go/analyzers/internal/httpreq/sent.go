package httpreq

import (
	"go/ast"
	"go/token"
	"go/types"
	"slices"
	"strings"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// IsSent reports a field that holds what a caller sent: the data.Token of
// json.NewDecoder(r.Body).Decode(&data), and that of Session{Token: r.FormValue("token")}. It follows the
// value through the functions of the package. What the program looks up for a request isn't sent:
// store.Find(r.PathValue("id")).
func (s *Scope) IsSent(field *ast.SelectorExpr) bool {
	return (&sentField{name: field.Sel.Name, seen: map[ast.Expr]bool{}}).isIn(s, field)
}

// sentField looks for the field of this name in what a caller sent.
type sentField struct {
	name string
	seen map[ast.Expr]bool
}

func (f *sentField) isIn(s *Scope, e ast.Expr) bool {
	e = ast.Unparen(e)
	if f.seen[e] {
		return false
	}

	f.seen[e] = true

	if s.Read(e) != nil {
		return true
	}

	switch x := e.(type) {
	case *ast.Ident:
		return f.isSet(s, x) || f.isInVar(s, x)
	case *ast.SelectorExpr, *ast.IndexExpr:
		// What w.Last got says nothing of w.Current.
		if root, ok := Root(x).(*ast.Ident); ok {
			return f.isSet(s, x) || f.isInVar(s, root)
		}

		return f.isIn(s, Root(x))
	case *ast.StarExpr:
		return f.isIn(s, x.X)
	case *ast.UnaryExpr:
		return x.Op == token.AND && f.isIn(s, x.X)
	case *ast.TypeAssertExpr:
		return f.isIn(s, x.X)
	case *ast.CompositeLit:
		return slices.ContainsFunc(x.Elts, func(item ast.Expr) bool {
			if pair, ok := item.(*ast.KeyValueExpr); ok {
				return f.isGiven(s, pair.Key, pair.Value)
			}

			return f.isIn(s, item)
		})
	case *ast.CallExpr:
		return f.isReturned(s, x)
	}

	return false
}

// isInVar looks at what the variable was given: where it stands, and by each caller of its function.
func (f *sentField) isInVar(s *Scope, id *ast.Ident) bool {
	isIt := func(e ast.Expr) bool { return f.isIn(s, e) }

	return slices.ContainsFunc(s.Given(s.Var(id)), isIt) || f.isPassed(s, s.Var(id))
}

// isGiven reports the value of a key that is the field, or that can hold it.
func (f *sentField) isGiven(s *Scope, key, value ast.Expr) bool {
	id, isName := key.(*ast.Ident)
	_, isText := typeutil.Under[*types.Basic](s.Info.TypeOf(value))

	return (!isName || id.Name == f.name || !isText) && f.isIn(s, value)
}

// isSet looks for data.Token = value, or that of a part of e or of what e is a part of.
func (f *sentField) isSet(s *Scope, e ast.Expr) bool {
	v := s.Var(Root(e))
	if v == nil {
		return false
	}

	for n := range ast.Preorder(s.Decl) {
		stmt, ok := n.(*ast.AssignStmt)
		if !ok {
			continue
		}

		for i, to := range stmt.Lhs {
			to, value := ast.Unparen(to), stmt.Rhs[min(i, len(stmt.Rhs)-1)]
			if s.Var(to) != nil || s.Var(Root(to)) != v || !Overlap(types.ExprString(to), types.ExprString(e)) {
				continue
			}

			sel, isField := to.(*ast.SelectorExpr)
			if isField && f.isGiven(s, sel.Sel, value) || !isField && f.isIn(s, value) {
				return true
			}
		}
	}

	return false
}

// Overlap reports two places, as the code writes them, of which one is in the other: p.Inner and p.Inner.Text.
func Overlap(a, b string) bool {
	short, long := a, b
	if len(a) > len(b) {
		short, long = b, a
	}

	rest, ok := strings.CutPrefix(long, short)

	return ok && (rest == "" || rest[0] == '.' || rest[0] == '[')
}

// isPassed looks at what the calls in the package pass for the parameter v, or as its receiver.
func (f *sentField) isPassed(s *Scope, v *types.Var) bool {
	decl, ok := s.Decl.(*ast.FuncDecl)
	if !ok || v == nil {
		return false
	}

	fn, _ := s.Info.Defs[decl.Name].(*types.Func)
	if fn == nil {
		return false
	}

	params, at := fn.Signature().Params(), -1

	for i := range params.Len() {
		if params.At(i) == v {
			at = i
		}
	}

	if at < 0 && fn.Signature().Recv() != v {
		return false
	}

	for _, from := range s.pkg.scopes {
		for call, called := range from.Calls {
			if called.Origin() != fn {
				continue
			}

			var given ast.Expr
			if sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr); ok && at < 0 {
				given = sel.X
			} else if at >= 0 && len(call.Args) > at {
				given = call.Args[at]
			}

			if given != nil && f.isIn(from, given) {
				return true
			}
		}
	}

	return false
}

// isReturned looks at what a function of the package returns. One of another package hands on what it reads:
// json.NewDecoder(body), api.DecodeSession(r).
func (f *sentField) isReturned(s *Scope, call *ast.CallExpr) bool {
	if s.Info.Types[call.Fun].IsType() {
		return f.isIn(s, call.Args[0])
	}

	fn := typeutil.CalleeFunc(s.Info, call)
	if fn == nil || fn.Pkg() == nil {
		return false
	}

	if decl := s.Body(fn.Origin()); decl != nil {
		in := s.pkg.scopes[decl]

		return in != nil && f.isResult(in, decl)
	}

	from := slices.Clone(call.Args)
	if sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr); ok && fn.Signature().Recv() != nil {
		from = append(from, sel.X)
	}

	hands := handsOn.MatchString(fn.Pkg().Path()) && givesText(fn)

	return slices.ContainsFunc(from, func(e ast.Expr) bool {
		return (hands || fills.MatchString(fn.Name()) && isUnread(s.Info.TypeOf(e))) && f.isIn(s, e)
	})
}

// isUnread reports what a decoder takes: a request, a reader or bytes. A text can be the name of a row.
func isUnread(t types.Type) bool {
	list, isList := typeutil.Under[*types.Slice](t)

	return IsRequest(t) || IsReader(t) || isList && IsText(list)
}

func (f *sentField) isResult(s *Scope, decl *ast.FuncDecl) bool {
	found := false

	ast.Inspect(decl.Body, func(n ast.Node) bool {
		if ret, ok := n.(*ast.ReturnStmt); ok {
			found = found || slices.ContainsFunc(ret.Results, func(e ast.Expr) bool { return f.isIn(s, e) })
			if len(ret.Results) == 0 {
				for _, field := range decl.Type.Results.List {
					found = found || slices.ContainsFunc(field.Names, func(id *ast.Ident) bool { return f.isIn(s, id) })
				}
			}
		}

		_, isFunc := n.(*ast.FuncLit)

		return !isFunc && !found
	})

	return found
}
