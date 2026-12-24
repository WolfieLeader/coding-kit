// Package massassign reports a request's body that sets a field which the caller
// must not choose: who someone is (IsAdmin, Role), or whose a row of the database
// is (an ID in a type with db, gorm or bun tags, or that GORM saves). Whoever
// sends {"isAdmin": true} then sets it.
//
// It reports a body that is decoded over a value that the server already holds,
// and one that a function gets whole, such as CreateUser(in). A handler that
// copies the fields it wants passes, and so does one that sets the field itself
// afterwards (in.OwnerID = user.ID) or refuses some values of it, a type that is
// named for what it takes, such as UpdateUserRequest, and a field that JSON
// leaves out (json:"-"). A default, as in if in.Role == "" { in.Role = "user" },
// leaves the choice to the caller.
package massassign

import (
	"go/ast"
	"go/constant"
	"go/token"
	"go/types"
	"reflect"
	"regexp"
	"slices"
	"strings"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

var (
	decodes = regexp.MustCompile(`(?i)^(?:must|should)?(?:bind|bodyparser|decode|parse|read|unmarshal)`)
	// takesFirst and takesLast are words in the name of a type that was written for a request.
	takesFirst = []string{"add", "create", "edit", "new", "patch", "set", "update"}
	takesLast  = []string{
		"args", "body", "command", "create", "dto", "form", "input", "options", "params", "patch", "payload", "req", "request", "update",
	}
	// rights names a field that says who someone is or what they may do.
	rights = regexp.MustCompile(`^(?:Is)?(?:Admin|Staff|Superuser|SuperUser|Root|Owner)$|^(?:Permissions?|Roles?)$`)
	// owns names a column that says which row this is, and whose.
	owns = regexp.MustCompile(`I[Dd]$`)
	// keeps begins the name of a function that writes what it gets.
	keeps = []string{"add", "create", "insert", "persist", "put", "register", "replace", "save", "set", "store", "update", "upsert"}
)

// Analyzer reports a request's body that sets a field which the caller must not choose.
var Analyzer = &analysis.Analyzer{
	Name: "massassign",
	Doc:  "report a request's body decoded into a row of the database, or into a type with a field such as IsAdmin",
	Run:  run,
}

func run(pass *analysis.Pass) (any, error) {
	httpreq.Decls(pass, func(s *httpreq.Scope) {
		for call, fn := range s.Calls {
			if !decodes.MatchString(fn.Name()) || !fromRequest(s, call) {
				continue
			}

			for _, arg := range call.Args {
				st, name := decodedInto(s, arg)
				if st == nil || takes(name) {
					continue
				}

				uses, isKept := keptBy(s, call, arg)
				if !isKept {
					continue
				}

				b := body{s, call, s.Var(pointed(arg)), uses}
				if field := b.chosen(st, false); field != "" {
					pass.Reportf(arg.Pos(), "whoever sends the request sets %s too: decode into a type with only the fields that the caller may choose, "+
						"and copy them over", field)
				}
			}
		}
	})

	return nil, nil
}

func fromRequest(s *httpreq.Scope, call *ast.CallExpr) bool {
	from := slices.Clone(call.Args)
	if sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr); ok {
		from = append(from, sel.X)
	}

	return slices.ContainsFunc(from, func(e ast.Expr) bool { return s.Read(e) != nil || httpreq.IsRequest(s.Info.TypeOf(e)) })
}

// decodedInto returns the struct that a body fills through the pointer to, or
// each struct of a list, and the name of its type.
func decodedInto(s *httpreq.Scope, to ast.Expr) (*types.Struct, string) {
	p, ok := typeutil.Under[*types.Pointer](s.Info.TypeOf(to))
	if !ok || httpreq.IsRequest(p) {
		return nil, ""
	}

	t := p.Elem()
	if list, ok := typeutil.Under[*types.Slice](t); ok {
		t = list.Elem()
	}

	if p, ok := typeutil.Under[*types.Pointer](t); ok {
		t = p.Elem()
	}

	st, _ := typeutil.Under[*types.Struct](t)

	return st, typeutil.TypeName(t)
}

func takes(name string) bool {
	words := typeutil.Words(name)

	return len(words) > 1 && slices.Contains(takesFirst, words[0]) || slices.Contains(takesLast, words[len(words)-1])
}

// body is a request's body in the variable in, and the calls that keep it whole.
type body struct {
	*httpreq.Scope

	decode *ast.CallExpr
	in     *types.Var
	uses   []ast.Node
}

// chosen returns the field of st that a caller must not choose and that the
// server doesn't decide itself, or "". It looks into an embedded struct too, such as gorm.Model.
func (b body) chosen(st *types.Struct, isRow bool) string {
	isRow = isRow || slices.ContainsFunc(b.uses, func(n ast.Node) bool {
		call, ok := n.(*ast.CallExpr)

		return ok && isOfGORM(typeutil.CalleeFunc(b.Info, call))
	})

	inChat := isMessage(st)

	for i := range st.NumFields() {
		field, tag := st.Field(i), reflect.StructTag(st.Tag(i))
		if !field.Exported() && !field.Embedded() || tag.Get("json") == "-" {
			continue
		}

		if inner, ok := typeutil.Under[*types.Struct](field.Type()); ok && field.Embedded() && tag.Get("json") == "" {
			if name := b.chosen(inner, isRow); name != "" {
				return name
			}
		}

		if inChat && (field.Name() == "Role" || field.Name() == "Roles") {
			continue
		}

		_, isColumn := tag.Lookup("db")
		isColumn = isColumn || isRow || tag.Get("gorm") != "" || tag.Get("bun") != ""

		if (rights.MatchString(field.Name()) || isColumn && owns.MatchString(field.Name())) && !b.decides(field.Name()) {
			return field.Name()
		}
	}

	return ""
}

// isMessage reports a message of a chat, whose Role is user or assistant.
func isMessage(st *types.Struct) bool {
	for field := range st.Fields() {
		if name := field.Name(); name == "Content" || name == "Parts" {
			return true
		}
	}

	return false
}

// decides reports whether the server sets the field, or asks about its value,
// before each place that keeps the body.
func (b body) decides(field string) bool {
	return b.in != nil && len(b.uses) > 0 && !slices.ContainsFunc(b.uses, func(use ast.Node) bool {
		return !b.sets(field, use) && !b.asks(field, use)
	})
}

// sets reports in.OwnerID = user.ID between the body and its use, on every way to it.
func (b body) sets(field string, use ast.Node) bool {
	for n := range ast.Preorder(b.Decl) {
		assign, ok := n.(*ast.AssignStmt)
		if !ok || assign.Pos() < b.decode.End() || use.Pos() < assign.Pos() || !b.IsBefore(assign, use) {
			continue
		}

		if slices.ContainsFunc(assign.Lhs, func(e ast.Expr) bool { return b.isField(e, field) }) {
			return true
		}
	}

	return false
}

// asks reports if in.IsAdmin { refuse(w); return } before the use. Whether the field is empty says nothing.
func (b body) asks(field string, use ast.Node) bool {
	return slices.ContainsFunc(b.When(use), func(f httpreq.Fact) bool {
		return f.Says(func(f httpreq.Fact) bool {
			if e, ok := f.Cond.(*ast.BinaryExpr); ok && (isEmpty(b.Info, e.X) || isEmpty(b.Info, e.Y)) {
				return false
			}

			found := false

			for n := range ast.Preorder(f.Cond) {
				e, ok := n.(ast.Expr)
				found = found || ok && b.isField(e, field)
			}

			return found
		})
	})
}

func isEmpty(info *types.Info, e ast.Expr) bool {
	tv := info.Types[e]

	return tv.IsNil() || tv.Value != nil && tv.Value.Kind() == constant.String && constant.StringVal(tv.Value) == ""
}

// isField reports in.OwnerID.
func (b body) isField(e ast.Expr, field string) bool {
	sel, ok := ast.Unparen(e).(*ast.SelectorExpr)

	return ok && sel.Sel.Name == field && b.Var(pointed(sel.X)) == b.in
}

func isOfGORM(fn *types.Func) bool {
	return fn != nil && fn.Pkg() != nil && strings.HasPrefix(fn.Pkg().Path(), "gorm.io/")
}

// keptBy reports whether a body goes over what the server holds, or whole into
// functions that write it, and returns these calls. One that is decoded into an
// empty value only waits for the handler to pick its fields.
func keptBy(s *httpreq.Scope, decode *ast.CallExpr, to ast.Expr) ([]ast.Node, bool) {
	v := s.Var(pointed(to))
	if v == nil {
		_, isMadeHere := pointed(to).(*ast.CompositeLit) // Exec(query, &[]user{}): what a query fills, and nobody holds

		return nil, !isMadeHere
	}

	var uses []ast.Node

	for call, fn := range s.Calls {
		if call != decode && slices.Contains(keeps, typeutil.Words(fn.Name())[0]) &&
			slices.ContainsFunc(call.Args, func(e ast.Expr) bool { return isSame(s, e, v, map[*types.Var]bool{}) }) {
			uses = append(uses, call)
		}
	}

	return uses, len(uses) > 0 || !isMadeEmpty(s, decode, v, pointed(to))
}

// isSame reports in, *in, a copy of it, and one of its elements.
func isSame(s *httpreq.Scope, e ast.Expr, v *types.Var, seen map[*types.Var]bool) bool {
	at := s.Var(pointed(e))
	if at == v || at == nil || seen[at] {
		return at == v
	}

	seen[at] = true

	return slices.ContainsFunc(s.Held(pointed(e)), func(held ast.Expr) bool { return s.Var(pointed(held)) != nil && isSame(s, held, v, seen) })
}

// isMadeEmpty reports var in user, in := &user{} and in := new(user).
func isMadeEmpty(s *httpreq.Scope, decode *ast.CallExpr, v *types.Var, name ast.Expr) bool {
	if v.Pkg() != nil && v.Parent() == v.Pkg().Scope() {
		return false // the whole package holds it
	}

	if fn, ok := s.Decl.(*ast.FuncDecl); ok && v.Pos() < fn.Body.Pos() {
		return false // the caller made it
	}

	return !slices.ContainsFunc(s.Held(name), func(e ast.Expr) bool {
		if decode.Pos() <= e.Pos() && e.End() <= decode.End() {
			return false // the body itself
		}

		switch e := pointed(e).(type) {
		case *ast.CompositeLit:
			return false
		case *ast.CallExpr:
			id, ok := ast.Unparen(e.Fun).(*ast.Ident)

			return !ok || id.Name != "new"
		}

		return true
	})
}

// pointed returns in for &in and *in.
func pointed(e ast.Expr) ast.Expr {
	switch e := ast.Unparen(e).(type) {
	case *ast.UnaryExpr:
		if e.Op == token.AND {
			return ast.Unparen(e.X)
		}

		return e
	case *ast.StarExpr:
		return ast.Unparen(e.X)
	default:
		return e
	}
}
