package httpreq

import (
	"go/ast"
	"go/constant"
	"go/token"
	"go/types"
	"regexp"
	"slices"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

var (
	// handsOn names the packages whose functions return the text they get, or read it.
	handsOn = regexp.MustCompile(`^(?:bufio|bytes|cmp|compress/\w+|encoding/(?:base32|base64|hex|json(?:/v2|/jsontext)?)|fmt|html|io|net|net/(?:http|url)|path(?:/filepath)?|slices|strings)$`)
	// fills names a function that writes into the variables it gets by address.
	fills = regexp.MustCompile(`(?i)^(?:must|should)?(?:bind|bodyparser|decode|parse|read|scan|unmarshal)`)
	// appends names a function that adds a text to a builder: b.WriteString(name), fmt.Fprintf(&b, "%s", name).
	appends = regexp.MustCompile(`^(?:Copy|Fprint(?:f|ln)?|Write(?:String)?)$`)
)

// Scope follows the values of one declaration: a function with the closures in it.
// What another function does with them, it doesn't see.
type Scope struct {
	Info *types.Info
	Decl ast.Decl

	pkg     *pkg
	holds   map[*types.Var][]ast.Expr // what each variable is given
	settled map[*types.Var]bool       // starts with a value, and has no other writer than the ones in holds
	empty   map[*types.Var]bool       // the same, and starts without a value: var ok bool
	errors  map[*types.Var][]ast.Expr // the calls that each error comes from
	parents map[ast.Node]ast.Node
}

// Decls calls visit for each declaration outside tests and generated files.
func Decls(pass *analysis.Pass, visit func(*Scope)) {
	shared := &pkg{pass: pass, scopes: map[ast.Decl]*Scope{}}

	var all []*Scope

	for _, f := range pass.Files {
		if typeutil.IsGenerated(f) || typeutil.IsTestFile(pass, f) {
			continue
		}

		for _, decl := range f.Decls {
			s := &Scope{Info: pass.TypesInfo, Decl: decl, pkg: shared}
			shared.scopes[decl] = s
			all = append(all, s)
		}
	}

	for _, s := range all {
		visit(s)
	}
}

// Calls yields each call in the declaration, with the function it calls. It leaves
// out f(pair()), in which one call fills every argument: there is none to look at.
func (s *Scope) Calls(yield func(*ast.CallExpr, *types.Func) bool) {
	for n := range ast.Preorder(s.Decl) {
		if call, ok := n.(*ast.CallExpr); ok && !s.isFilledByOne(call) {
			if fn := typeutil.CalleeFunc(s.Info, call); fn != nil && !yield(call, fn) {
				return
			}
		}
	}
}

func (s *Scope) isFilledByOne(call *ast.CallExpr) bool {
	if len(call.Args) != 1 {
		return false
	}

	_, ok := s.Info.TypeOf(call.Args[0]).(*types.Tuple)

	return ok
}

// Read returns the place where e reads the request, such as r.Host or
// r.FormValue("name"), and nil when this declaration shows none.
func (s *Scope) Read(e ast.Expr) ast.Expr {
	s.index()

	return s.read(e, map[*types.Var]bool{})
}

// Held returns what e is made of: e itself, or what the variable e was given.
// For a variable of the package that is what it starts with, when no code changes it.
func (s *Scope) Held(e ast.Expr) []ast.Expr {
	s.index()

	v := s.Var(e)
	if v == nil {
		return []ast.Expr{ast.Unparen(e)}
	}

	if len(s.holds[v]) == 0 {
		if start := s.pkg.start(v); start != nil {
			return []ast.Expr{start}
		}
	}

	return s.holds[v]
}

// Always reports whether e is so, or everything that the variable e can hold. What a
// caller gives, a zero value and a write through a pointer are not in sight: with one
// of those, the program picks at run time.
func (s *Scope) Always(e ast.Expr, is func(ast.Expr) bool) bool {
	held := s.Held(e)
	if v := s.Var(e); v != nil && !s.settled[v] && s.pkg.start(v) == nil {
		return false
	}

	return !slices.ContainsFunc(held, func(e ast.Expr) bool { return !is(e) })
}

// StartsHere reports whether Given shows all that v can hold: it is no parameter,
// and nothing writes into it through a pointer.
func (s *Scope) StartsHere(v *types.Var) bool {
	s.index()

	return s.settled[v] || s.empty[v]
}

// Given returns what the declaration gives to v.
func (s *Scope) Given(v *types.Var) []ast.Expr {
	s.index()

	return s.holds[v]
}

// IsMadeOf reports whether part stands in e, or in what a variable in e was given.
func (s *Scope) IsMadeOf(e, part ast.Expr) bool { return s.isMadeOf(e, part, map[ast.Expr]bool{}) }

func (s *Scope) isMadeOf(e, part ast.Expr, seen map[ast.Expr]bool) bool {
	found := false

	ast.Inspect(e, func(n ast.Node) bool {
		x, ok := n.(ast.Expr)
		if !ok || found || seen[x] {
			return !found
		}

		seen[x] = true
		found = x == part

		if id, ok := x.(*ast.Ident); ok && !found {
			found = slices.ContainsFunc(s.Held(id), func(held ast.Expr) bool { return s.isMadeOf(held, part, seen) })
		}

		return !found
	})

	return found
}

// Func returns the innermost function around n: a closure, or the declaration.
func (s *Scope) Func(n ast.Node) ast.Node {
	s.index()

	for at := s.parents[n]; at != nil; at = s.parents[at] {
		if _, ok := at.(*ast.FuncLit); ok {
			return at
		}
	}

	return s.Decl
}

// Body returns the declaration of fn, when it stands in this package.
func (s *Scope) Body(fn *types.Func) *ast.FuncDecl { return s.pkg.funcs()[fn] }

// Var returns the variable that e names, or nil.
func (s *Scope) Var(e ast.Expr) *types.Var {
	id, ok := ast.Unparen(e).(*ast.Ident)
	if !ok {
		return nil
	}

	v, _ := s.Info.ObjectOf(id).(*types.Var)

	return v
}

// Text returns the constant text of e, or "".
func (s *Scope) Text(e ast.Expr) string {
	if val := s.Info.Types[e].Value; val != nil && val.Kind() == constant.String {
		return constant.StringVal(val)
	}

	return ""
}

func (s *Scope) read(e ast.Expr, seen map[*types.Var]bool) ast.Expr {
	e = ast.Unparen(e)

	switch e := e.(type) {
	case *ast.Ident:
		if v := s.Var(e); v != nil && len(s.holds[v]) == 0 && IsRequest(v.Type()) {
			return e // the r of decodeJSON(r, &in)
		}

		return s.readVar(s.Var(e), seen)
	case *ast.BinaryExpr:
		if from := s.read(e.X, seen); from != nil || e.Op != token.ADD {
			return from
		}

		return s.read(e.Y, seen)
	case *ast.IndexExpr:
		if typeutil.IsNamedType(s.Info.TypeOf(e.X), "net/http", "Header") && s.read(e.X, seen) != nil {
			return e
		}
		return s.read(e.X, seen)
	case *ast.SliceExpr:
		return s.read(e.X, seen)
	case *ast.StarExpr:
		return s.read(e.X, seen)
	case *ast.UnaryExpr: // &r.Host
		return s.read(e.X, seen)
	case *ast.SelectorExpr:
		if !IsText(s.Info.TypeOf(e)) && !IsRequest(s.Info.TypeOf(e)) {
			return nil
		}

		if from, isParsed := s.readParsed(e.X, seen); isParsed {
			return from
		}

		if IsRequest(s.Info.TypeOf(e.X)) || s.read(e.X, seen) != nil {
			return e
		}
	case *ast.CallExpr:
		return s.readCall(e, seen)
	}

	return nil
}

// readParsed returns what an address was parsed from: origin for the u of u, err := url.Parse(origin).
func (s *Scope) readParsed(e ast.Expr, seen map[*types.Var]bool) (ast.Expr, bool) {
	v := s.Var(e)
	if v == nil || len(s.holds[v]) == 0 || !typeutil.IsNamedOrPtr(v.Type(), "net/url", "URL") {
		return nil, false
	}

	for _, held := range s.holds[v] {
		call, ok := ast.Unparen(held).(*ast.CallExpr)
		if !ok || !isOfGo(typeutil.CalleeFunc(s.Info, call)) {
			return nil, false
		}
	}

	return s.readVar(v, seen), true
}

func (s *Scope) readVar(v *types.Var, seen map[*types.Var]bool) ast.Expr {
	if v == nil || seen[v] {
		return nil
	}

	seen[v] = true

	for _, held := range s.holds[v] {
		if from := s.read(held, seen); from != nil {
			return from
		}
	}

	return nil
}

func (s *Scope) readCall(call *ast.CallExpr, seen map[*types.Var]bool) ast.Expr {
	if s.Info.Types[call.Fun].IsType() && len(call.Args) == 1 {
		return s.read(call.Args[0], seen)
	}

	fn := typeutil.CalleeFunc(s.Info, call)
	if fn == nil || fn.Pkg() == nil {
		return nil
	}

	if !givesText(fn) {
		if s.appendsTo(call, fn) == nil {
			return nil
		}

		for _, arg := range call.Args { // what a builder is given
			if from := s.read(arg, seen); from != nil {
				return from
			}
		}

		return nil
	}

	if sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr); ok && fn.Signature().Recv() != nil {
		isRequest := IsRequest(s.Info.TypeOf(sel.X))
		if isRequest && IsStored(fn) && !slices.Contains(Packages, fn.Pkg().Path()) {
			return nil
		}

		if isRequest || s.read(sel.X, seen) != nil {
			return call
		}
	}

	for _, arg := range call.Args {
		// chi.URLParam(r, "name").
		if IsRequest(s.Info.TypeOf(arg)) && fn.Name() == "URLParam" {
			return call
		}

		if handsOn.MatchString(fn.Pkg().Path()) {
			if from := s.read(arg, seen); from != nil {
				return from
			}
		}
	}

	return nil
}

func givesText(fn *types.Func) bool {
	results := fn.Signature().Results()

	return results.Len() > 0 && (IsText(results.At(0).Type()) || IsRequest(results.At(0).Type()) ||
		typeutil.IsNamedOrPtr(results.At(0).Type(), "net/http", "Cookie"))
}

func (s *Scope) index() {
	if s.holds != nil {
		return
	}

	s.holds, s.errors, s.parents = map[*types.Var][]ast.Expr{}, map[*types.Var][]ast.Expr{}, map[ast.Node]ast.Node{}
	s.settled, s.empty = map[*types.Var]bool{}, map[*types.Var]bool{}

	ast.PreorderStack(s.Decl, nil, func(n ast.Node, stack []ast.Node) bool {
		if len(stack) > 0 {
			s.parents[n] = stack[len(stack)-1]
		}

		switch n := n.(type) {
		case *ast.AssignStmt:
			given := n.Rhs
			if n.Tok == token.ADD_ASSIGN { // a += b gives a + b
				given = []ast.Expr{&ast.BinaryExpr{X: n.Lhs[0], OpPos: n.TokPos, Op: token.ADD, Y: n.Rhs[0]}}
				s.parents[given[0]] = n
			}

			s.give(n.Lhs, given)
		case *ast.ValueSpec:
			names := make([]ast.Expr, len(n.Names))
			for i, name := range n.Names {
				names[i] = name
			}

			s.give(names, n.Values)

			if len(n.Values) == 0 {
				s.startEmpty(n.Names)
			}
		case *ast.FuncType:
			if n.Results != nil {
				for _, result := range n.Results.List {
					s.startEmpty(result.Names)
				}
			}
		case *ast.RangeStmt:
			s.give([]ast.Expr{n.Key, n.Value}, []ast.Expr{n.X, n.X})
		case *ast.UnaryExpr:
			if n.Op == token.AND {
				delete(s.settled, s.Var(n.X))
				delete(s.empty, s.Var(n.X))
			}
		case *ast.CallExpr:
			s.indexCall(n)
		}

		return true
	})
}

// give notes that each variable on the left is given what stands on the right.
func (s *Scope) give(to, from []ast.Expr) {
	for i, e := range to {
		if e == nil || len(from) == 0 {
			continue
		}

		v, given := s.Var(e), from[min(i, len(from)-1)]

		switch {
		case v == nil:
		case typeutil.IsError(v.Type()):
			s.errors[v] = append(s.errors[v], ast.Unparen(given))
		default:
			s.settled[v] = s.settled[v] || v.Pos() == e.Pos()
			s.holds[v] = append(s.holds[v], given)
		}
	}
}

func (s *Scope) startEmpty(names []*ast.Ident) {
	for _, name := range names {
		s.empty[s.Var(name)] = true
	}
}

func (s *Scope) indexCall(call *ast.CallExpr) {
	fn := typeutil.CalleeFunc(s.Info, call)
	if fn == nil {
		return
	}

	if v := s.appendsTo(call, fn); v != nil {
		s.holds[v] = append(s.holds[v], call)
	}

	if !fills.MatchString(fn.Name()) {
		return
	}

	from := slices.Clone(call.Args)
	if sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr); ok && fn.Signature().Recv() != nil {
		from = append(from, sel.X)
	}

	for _, arg := range call.Args {
		v := s.Var(pointed(arg))
		if _, isPointer := typeutil.Under[*types.Pointer](s.Info.TypeOf(arg)); v == nil || !isPointer || IsRequest(v.Type()) {
			continue
		}

		s.holds[v] = append(s.holds[v], slices.DeleteFunc(slices.Clone(from), func(e ast.Expr) bool { return e == arg })...)
	}
}

// appendsTo returns the builder that call adds to, or nil.
func (s *Scope) appendsTo(call *ast.CallExpr, fn *types.Func) *types.Var {
	if !appends.MatchString(fn.Name()) {
		return nil
	}

	var to ast.Expr
	if sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr); ok && fn.Signature().Recv() != nil {
		to = sel.X
	} else if len(call.Args) > 0 {
		to = call.Args[0]
	}

	if to == nil || !IsBuilder(s.Info.TypeOf(to)) {
		return nil
	}

	return s.Var(pointed(to))
}

// pointed returns in of &in.
func pointed(e ast.Expr) ast.Expr {
	if addr, ok := ast.Unparen(e).(*ast.UnaryExpr); ok && addr.Op == token.AND {
		return addr.X
	}

	return e
}
