package tokencheck

import (
	"go/ast"
	"go/token"
	"go/types"
	"regexp"
	"slices"
	"strings"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

var (
	ownMethod   = regexp.MustCompile(`^"HS\d+"$|^SigningMethodHS\d+$|^SigningMethodHMAC$`)
	otherMethod = regexp.MustCompile(`^"(?:RS|ES|PS|Ed)\w+"$|^SigningMethod(?:RS|ES|PS|Ed|EC)\w+$`)
	asksClaims  = regexp.MustCompile(`^(?i:verify|validate|check)`)
)

// missingChecks returns what jwt.Parse(raw, key, options…) takes from anyone, and the options that say no to it.
// A parser or an option that the declaration doesn't show may say it already, so there it returns nothing.
func missingChecks(s *httpreq.Scope, call *ast.CallExpr, fn *types.Func) (what, options []string) {
	if !golangJWT.MatchString(fn.Pkg().Path()) || fn.Name() != "Parse" && fn.Name() != "ParseWithClaims" {
		return nil, nil
	}

	given, isInSight := optionsOf(s, call, fn)
	if !isInSight {
		return nil, nil
	}

	key := call.Args[len(call.Args)-1]
	if fn.Signature().Recv() == nil {
		key = call.Args[fn.Signature().Params().Len()-2]
	}

	ask := func(option, takes string) {
		if fn.Pkg().Scope().Lookup(option) != nil {
			what, options = append(what, takes), append(options, "jwt."+option)
		}
	}

	keyBody := bodyOf(s, key)
	if given["WithValidMethods"] == nil && !asksMethod(keyBody) {
		ask("WithValidMethods", "that was signed with any method")
	}

	if isOwnSecret(s, given["WithValidMethods"], keyBody) || handsClaimsOn(s, call, fn) {
		return what, options
	}

	if !addValidatorOptions(s, call, fn, given) {
		return what, options
	}

	if given["WithIssuer"] == nil && !asksClaim(s, keyBody, "iss", "Issuer", "GetIssuer") {
		ask("WithIssuer", "from any issuer")
	}

	if given["WithAudience"] == nil && given["WithAllAudiences"] == nil && !asksClaim(s, keyBody, "aud", "Audience", "GetAudience") {
		ask("WithAudience", "for any audience")
	}

	return what, options
}

// optionsOf returns the options of a call by their names, when each is written in the declaration or the package.
func optionsOf(s *httpreq.Scope, call *ast.CallExpr, fn *types.Func) (map[string]*ast.CallExpr, bool) {
	if fn.Signature().Recv() != nil {
		call = callIn(s, receiver(call))
		if fn = typeutil.CalleeFunc(s.Info, call); fn == nil || fn.Name() != "NewParser" {
			return nil, false
		}
	}

	given := map[string]*ast.CallExpr{}
	if !collectOptions(s, call, fn, given) {
		return nil, false
	}

	return given, true
}

func collectOptions(s *httpreq.Scope, call *ast.CallExpr, fn *types.Func, given map[string]*ast.CallExpr) bool {
	if !fn.Signature().Variadic() || call.Ellipsis.IsValid() {
		return false
	}

	for _, arg := range call.Args[fn.Signature().Params().Len()-1:] {
		option := callIn(s, arg)

		made := typeutil.CalleeFunc(s.Info, option)
		if made == nil || made.Pkg() != fn.Pkg() {
			return false
		}

		given[made.Name()] = option
	}

	return true
}

// addValidatorOptions adds options from a jwt.NewValidator(...).Validate(claims) call on parse's claims.
// It returns false when an opaque Validator validates the claims so its options are not in sight.
func addValidatorOptions(s *httpreq.Scope, parse *ast.CallExpr, fn *types.Func, given map[string]*ast.CallExpr) bool {
	for other, otherFn := range s.Calls {
		if otherFn.Pkg() != fn.Pkg() || otherFn.Name() != "Validate" || len(other.Args) != 1 || !validatesCall(s, parse, fn, other.Args[0]) {
			continue
		}

		ctor := callIn(s, receiver(other))
		ctorFn := typeutil.CalleeFunc(s.Info, ctor)
		if ctorFn == nil || ctorFn.Name() != "NewValidator" || !collectOptions(s, ctor, ctorFn, given) {
			return false
		}
	}

	return true
}

func validatesCall(s *httpreq.Scope, parse *ast.CallExpr, fn *types.Func, claims ast.Expr) bool {
	if s.IsMadeOf(claims, parse) {
		return true
	}

	if fn.Name() != "ParseWithClaims" {
		return false
	}

	v := s.Var(unaddr(parse.Args[1]))

	return v != nil && v == s.Var(unaddr(claims))
}

func unaddr(e ast.Expr) ast.Expr {
	if addr, ok := ast.Unparen(e).(*ast.UnaryExpr); ok && addr.Op == token.AND {
		return addr.X
	}

	return e
}

// callIn returns the call that e is, or that the variable e holds and nothing else.
func callIn(s *httpreq.Scope, e ast.Expr) *ast.CallExpr {
	held := s.Held(e)
	if len(held) != 1 {
		return nil
	}

	call, _ := ast.Unparen(held[0]).(*ast.CallExpr)

	return call
}

// bodyOf returns the function that gives the key: one written here, one of the package, or the one that a call of
// the package makes. It returns nil for any other.
func bodyOf(s *httpreq.Scope, key ast.Expr) ast.Node {
	held := s.Held(key)
	if len(held) != 1 {
		return nil
	}

	e := ast.Unparen(held[0])
	if lit, ok := e.(*ast.FuncLit); ok {
		return lit
	}

	if call, ok := e.(*ast.CallExpr); ok {
		e = call.Fun
	}

	if name := typeutil.UsedIdent(e); name != nil {
		if fn, ok := s.Info.Uses[name].(*types.Func); ok && s.Body(fn) != nil {
			return s.Body(fn)
		}
	}

	return nil
}

// names returns each name and each text in n.
func names(n ast.Node) []string {
	var all []string

	if n == nil {
		return nil
	}

	for n := range ast.Preorder(n) {
		switch n := n.(type) {
		case *ast.Ident:
			all = append(all, n.Name)
		case *ast.BasicLit:
			if n.Kind == token.STRING {
				all = append(all, `"`+strings.Trim(n.Value, "\"`")+`"`)
			}
		}
	}

	return all
}

// asksMethod reports a key's function that looks at token.Method or token.Header["alg"].
func asksMethod(keyBody ast.Node) bool {
	return slices.ContainsFunc(names(keyBody), func(name string) bool { return name == "Method" || name == `"alg"` })
}

// isOwnSecret reports a token that is signed with an HMAC. Whoever checks that one can also sign it, so its issuer
// is the program itself.
func isOwnSecret(s *httpreq.Scope, methods *ast.CallExpr, keyBody ast.Node) bool {
	said := names(keyBody)

	if methods != nil {
		said = nil
		for _, held := range s.Held(methods.Args[0]) {
			said = append(said, names(held)...)
		}
	}

	if slices.ContainsFunc(said, otherMethod.MatchString) {
		return false
	}

	return slices.ContainsFunc(said, ownMethod.MatchString) || methods == nil && returnsBytes(s, keyBody)
}

func returnsBytes(s *httpreq.Scope, keyBody ast.Node) bool {
	if keyBody == nil {
		return false
	}

	for n := range ast.Preorder(keyBody) {
		if ret, ok := n.(*ast.ReturnStmt); ok && len(ret.Results) == 2 && types.ExprString(ret.Results[0]) != "nil" {
			if t := s.Info.TypeOf(ret.Results[0]); t != nil && types.Identical(t.Underlying(), types.NewSlice(types.Typ[types.Byte])) {
				return true
			}
		}
	}

	return false
}

// asksClaim reports a question about claims.Issuer or claims["iss"] in the declaration or in the key's function.
func asksClaim(s *httpreq.Scope, keyBody ast.Node, short string, fields ...string) bool {
	isClaim := func(e ast.Expr) bool {
		switch e := e.(type) {
		case *ast.SelectorExpr:
			return slices.Contains(fields, e.Sel.Name)
		case *ast.IndexExpr:
			return s.Text(e.Index) == short
		}

		return false
	}

	return asks(s, s.Decl, isClaim, map[*types.Var]bool{}) || keyBody != nil && asks(s, keyBody, isClaim, map[*types.Var]bool{})
}

// asks reports whether code in body decides something by a value that isIt knows, or by a variable that holds one:
// it compares the value, looks it up in a map, or gives it to a function that answers with a bool or an error.
func asks(s *httpreq.Scope, body ast.Node, isIt func(ast.Expr) bool, seen map[*types.Var]bool) bool {
	found := false

	ast.PreorderStack(body, nil, func(n ast.Node, stack []ast.Node) bool {
		e, ok := n.(ast.Expr)
		if !ok || found || !isIt(e) {
			return !found
		}

		isAsked, to := decides(s, e, stack)
		found = isAsked

		for _, name := range to {
			if v := s.Var(name); v != nil && !seen[v] {
				seen[v] = true
				found = found || asks(s, body, func(e ast.Expr) bool { return s.Var(e) == v && s.Info.Defs[identOf(e)] == nil }, seen)
			}
		}

		return !found
	})

	return found
}

func identOf(e ast.Expr) *ast.Ident {
	id, _ := ast.Unparen(e).(*ast.Ident)

	return id
}

// decides follows e outwards. It reports a question that the code asks about it, or returns what gets the value.
func decides(s *httpreq.Scope, e ast.Expr, stack []ast.Node) (bool, []ast.Expr) {
	var child ast.Node = e

	for _, at := range slices.Backward(stack) {
		switch at := at.(type) {
		case *ast.BinaryExpr:
			if at.Op != token.ADD && at.Op != token.LAND && at.Op != token.LOR {
				return !isEmpty(s, at.X) && !isEmpty(s, at.Y), nil // iss == "" says nothing of whose it is
			}
		case *ast.IndexExpr:
			if _, isMap := typeutil.Under[*types.Map](s.Info.TypeOf(at.X)); isMap && child == ast.Node(at.Index) {
				return true, nil
			}
		case *ast.CaseClause, *ast.SwitchStmt, *ast.IfStmt, *ast.ForStmt:
			return true, nil
		case *ast.CallExpr:
			if isAsked, goesOn := answers(s, at, child); isAsked || !goesOn {
				return isAsked, nil
			}
		case *ast.AssignStmt:
			i := slices.IndexFunc(at.Rhs, func(e ast.Expr) bool { return ast.Node(e) == child })
			if i < 0 {
				return false, nil
			}

			return false, at.Lhs[i : i+1]
		case *ast.ValueSpec:
			i := slices.IndexFunc(at.Values, func(e ast.Expr) bool { return ast.Node(e) == child })
			if i < 0 {
				return false, nil
			}

			return false, []ast.Expr{at.Names[i]}
		case *ast.RangeStmt:
			return false, []ast.Expr{at.Key, at.Value}
		case ast.Stmt, *ast.FuncLit:
			return false, nil
		}

		child = at
	}

	return false, nil
}

// answers reports whether a call says with a bool or an error what it thinks of the value in from. If it doesn't,
// goesOn says whether what it returns can still hold the value, as strings.TrimSpace does.
func answers(s *httpreq.Scope, call *ast.CallExpr, from ast.Node) (isAnswer, goesOn bool) {
	fn := typeutil.CalleeFunc(s.Info, call)
	if fn == nil {
		return !s.Info.Types[call.Fun].IsType() && !s.Info.Types[call.Fun].IsBuiltin(), true // cfg.IsOurs(iss), and string(iss)
	}

	if fn.Pkg() != nil && prints.MatchString(fn.Pkg().Path()) || reads.MatchString(fn.Name()) {
		return false, false
	}

	results := fn.Signature().Results()
	if results.Len() == 0 {
		return false, false
	}

	last := results.At(results.Len() - 1).Type()
	isBool := types.Identical(last.Underlying(), types.Typ[types.Bool])

	if from == ast.Node(call.Fun) { // claims.GetIssuer() reads it
		return isBool, true
	}

	return isBool || typeutil.IsError(last), true
}

func isEmpty(s *httpreq.Scope, e ast.Expr) bool {
	tv := s.Info.Types[e]

	return tv.IsNil() || tv.Value != nil && (tv.Value.ExactString() == `""` || tv.Value.ExactString() == "0")
}

// handsClaimsOn reports a function such as validateClaims(claims) that gets the claims or the token, and claims
// with a method Validate, which the package runs.
func handsClaimsOn(s *httpreq.Scope, parse *ast.CallExpr, fn *types.Func) bool {
	var claims types.Type

	if fn.Name() == "ParseWithClaims" {
		claims = pointed(s.Info.TypeOf(parse.Args[1]))
		if check, _, _ := types.LookupFieldOrMethod(claims, true, s.Info.ObjectOf(typeutil.UsedIdent(parse.Fun)).Pkg(), "Validate"); check != nil {
			return true
		}
	}

	isIt := func(e ast.Expr) bool {
		t := s.Info.TypeOf(e)
		if t == nil {
			return false
		}

		t = pointed(t)

		return claims != nil && types.Identical(t, claims) || typeutil.IsNamedType(t, fn.Pkg().Path(), "Token") || typeutil.IsNamedType(t, fn.Pkg().Path(), "MapClaims")
	}

	for call, other := range s.Calls {
		if asksClaims.MatchString(other.Name()) && other.Pkg() != fn.Pkg() &&
			(slices.ContainsFunc(call.Args, isIt) || receiver(call) != nil && isIt(receiver(call))) {
			return true
		}
	}

	return false
}

func pointed(t types.Type) types.Type {
	if pointer, ok := t.Underlying().(*types.Pointer); ok {
		return pointer.Elem()
	}

	return t
}
