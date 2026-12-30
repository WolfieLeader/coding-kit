// Package tokencheck reports four mistakes with a JSON Web Token.
//
// ParseUnverified reads a token and doesn't look at its signature, so anyone
// can write one that says they are an admin. Its own documentation says: "don't
// use this method unless you know what you're doing". These pass: a function that
// reads a token this way to pick the key, and then parses the same token with it
// (not one that falls back to it when the check failed);
// an id_token that golang.org/x/oauth2 just got from the provider itself; and a
// function with Unverified in its name, which leaves the question to its caller.
//
// Parse and ParseWithClaims say with their error that the signature is wrong, and
// fill in the claims all the same. So token, _ := jwt.Parse(raw, key) takes any
// token, unless the function asks token.Valid.
//
// NewWithClaims with claims that are written in the code and have no exp makes a
// token that works forever, also after someone stole it, and so does New when
// nothing sets "exp" on it. Claims that another function makes or gets, or that
// get their end later, pass.
//
// Parse of golang-jwt with a good signature still says nothing of who the token is
// for. One provider signs the tokens of all its customers with the same key, so
// without WithIssuer and WithAudience a token that it made for another app works
// here, and WithValidMethods keeps the token from choosing how it is checked. A
// secret of the program's own needs only the last one, and so does code that compares
// the issuer and the audience itself. A log line that shows them refuses nobody.
// The method "none" is no signature at all.
package tokencheck

import (
	"go/ast"
	"go/token"
	"go/types"
	"regexp"
	"slices"
	"strings"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

var (
	jwtPackage = regexp.MustCompile(`^github\.com/(?:golang-jwt/jwt|go-jose/go-jose)(?:/v\d+)?(?:/jwt)?$`)
	golangJWT  = regexp.MustCompile(`^github\.com/golang-jwt/jwt(?:/v\d+)?$`)
	unverified = regexp.MustCompile(`(?i)insecure|unsafe|unverified|withoutverif`)
	parses     = regexp.MustCompile(`^(?:Claims|Parse|ParseWithClaims)$`)
	prints     = regexp.MustCompile(`^(?:errors|fmt|log|log/slog)$`)
	// reads names a function that only looks at what it gets: logClaims, json.Marshal.
	reads = regexp.MustCompile(`(?i)^(?:audit|debug|dump|encode|log|marshal|print|record|trace)`)
	// ofToken and ofOther hold the words of a check that is, and isn't, one of the signature:
	// verifyGoogleToken, verifyTokenNotRevoked.
	ofToken = []string{"bearer", "jws", "jwt", "key", "signature", "signed", "token"}
	ofOther = []string{"active", "age", "blacklisted", "blocked", "csrf", "expired", "expiration", "expiry", "not", "revoked", "revocation", "scope", "scopes", "unused"}
)

// Analyzer reports a token that nobody checks, and one that never ends.
var Analyzer = &analysis.Analyzer{
	Name: "tokencheck",
	Doc:  "report a JSON Web Token read without its signature, taken from any issuer, or signed with no end",
	Run:  run,
}

const noEnd = "this token has no end, so a stolen one works forever: set ExpiresAt (\"exp\" in a MapClaims)"

func run(pass *analysis.Pass) (any, error) {
	httpreq.Decls(pass, func(s *httpreq.Scope) {
		dropped := droppedErrors(s)

		for call, fn := range s.Calls {
			if fn.Pkg() == nil || !jwtPackage.MatchString(fn.Pkg().Path()) {
				continue
			}

			checkCall(pass, s, call, fn)

			if what, options := missingChecks(s, call, fn); len(what) > 0 && !slices.Contains(dropped, call) {
				pass.Reportf(call.Pos(), "%s takes a token %s: pass it %s", fn.Name(), listed(what), strings.Join(options, ", "))
			}
		}

		for _, call := range dropped {
			pass.Reportf(call.Pos(), "%s says with its error that the signature is wrong, and nobody reads it, "+
				"so anyone can write a token that says they are an admin: check the error before you use the claims", typeutil.UsedIdent(call.Fun).Name)
		}
	})

	return nil, nil
}

// checkCall reports a token that is read without its check, and one that is made without a signature or an end.
func checkCall(pass *analysis.Pass, s *httpreq.Scope, call *ast.CallExpr, fn *types.Func) {
	isGolangJWT := golangJWT.MatchString(fn.Pkg().Path())

	switch fn.Name() {
	case "ParseUnverified", "UnsafeClaimsWithoutVerification", "UnsafePayloadWithoutVerification":
		if token := tokenOf(call, fn.Name()); !isVerifiedToo(s, call, token) && !isFromProvider(s, token) && !saysUnverified(s) {
			pass.Reportf(call.Pos(), "%s reads the token and checks nothing, so anyone can write one that says they are an admin: "+
				"use ParseWithClaims with the issuer's key", fn.Name())
		}
	case "NewWithClaims":
		if len(call.Args) > 1 && hasNoEnd(s, call.Args[1], map[ast.Expr]bool{}) {
			pass.Reportf(call.Args[1].Pos(), noEnd)
		}
	case "New":
		if isGolangJWT && staysEndless(s, call) {
			pass.Reportf(call.Pos(), noEnd)
		}
	}

	does := map[string]string{"New": "makes", "NewWithClaims": "makes", "WithValidMethods": "takes"}[fn.Name()]
	if does != "" && isGolangJWT && len(call.Args) > 0 && hasNoMethod(s, call.Args[0]) {
		pass.Reportf(call.Pos(), "%s %s a token without a signature, so anyone can write one: leave out \"none\"", fn.Name(), does)
	}
}

// listed returns "a, b and c".
func listed(parts []string) string {
	last := len(parts) - 1
	if last == 0 {
		return parts[0]
	}

	return strings.Join(parts[:last], ", ") + " and " + parts[last]
}

// hasNoMethod reports the signing method "none" in e, or in one of the values it can have.
func hasNoMethod(s *httpreq.Scope, e ast.Expr) bool {
	return slices.ContainsFunc(s.Held(e), func(held ast.Expr) bool {
		return slices.ContainsFunc(names(held), func(name string) bool { return name == `"none"` || name == "SigningMethodNone" })
	})
}

// droppedErrors returns jwt.Parse(raw, key) of token, _ := jwt.Parse(raw, key), when
// the declaration doesn't ask the Valid of that token either.
func droppedErrors(s *httpreq.Scope) []*ast.CallExpr {
	var (
		dropped []*ast.CallExpr
		asked   []ast.Expr                     // the token of each token.Valid
		tokens  = map[*ast.CallExpr]ast.Expr{} // what each call gives its token to
	)

	for n := range ast.Preorder(s.Decl) {
		var (
			call *ast.CallExpr
			to   []ast.Expr
		)

		switch n := n.(type) {
		case *ast.SelectorExpr:
			// oauth2.Token has a method of that name, which says nothing of a signature.
			if field, ok := s.Info.Uses[n.Sel].(*types.Var); ok && field.Name() == "Valid" && field.Pkg() != nil &&
				golangJWT.MatchString(field.Pkg().Path()) {
				asked = append(asked, n.X)
			}
		case *ast.ExprStmt:
			call, _ = ast.Unparen(n.X).(*ast.CallExpr)
		case *ast.AssignStmt:
			if len(n.Rhs) == 1 && isBlank(n.Lhs[len(n.Lhs)-1]) {
				call, _ = ast.Unparen(n.Rhs[0]).(*ast.CallExpr)
				to = n.Lhs
			}
		}

		fn := typeutil.CalleeFunc(s.Info, call)
		if fn == nil || fn.Pkg() == nil || !jwtPackage.MatchString(fn.Pkg().Path()) {
			continue
		}

		// Parse with both dropped gives nothing to use.
		isUsed := fn.Name() == "Parse" && len(to) == 2 && !isBlank(to[0])
		if isUsed || fn.Name() == "ParseWithClaims" || typeutil.TypeName(recvOf(fn)) == "JSONWebToken" && fn.Name() == "Claims" {
			dropped = append(dropped, call)

			if len(to) == 2 {
				tokens[call] = to[0]
			}
		}
	}

	return slices.DeleteFunc(dropped, func(call *ast.CallExpr) bool {
		return slices.ContainsFunc(asked, func(token ast.Expr) bool {
			return s.IsMadeOf(token, call) || tokens[call] != nil && types.ExprString(token) == types.ExprString(tokens[call])
		})
	})
}

func recvOf(fn *types.Func) types.Type {
	if recv := fn.Signature().Recv(); recv != nil {
		return recv.Type()
	}

	return types.Typ[types.Invalid]
}

func isBlank(e ast.Expr) bool {
	id, ok := e.(*ast.Ident)

	return ok && id.Name == "_"
}

// tokenOf returns the token that call reads: parser.ParseUnverified(token, …), or
// token.UnsafeClaimsWithoutVerification(…).
func tokenOf(call *ast.CallExpr, name string) ast.Expr {
	if name == "ParseUnverified" && len(call.Args) > 0 {
		return call.Args[0]
	}

	return receiver(call)
}

// isFromProvider reports answer.Extra("id_token").(string), which needs no other
// proof when it came over TLS (OpenID Connect Core 3.1.3.7). A variable has to hold
// nothing else: not what the caller gave, and not r.FormValue("id_token").
func isFromProvider(s *httpreq.Scope, token ast.Expr) bool {
	if token == nil {
		return false
	}

	if v := s.Var(token); v != nil && !s.StartsHere(v) {
		return false
	}

	held := slices.DeleteFunc(slices.Clone(s.Held(token)), s.IsNothing)

	return len(held) > 0 && !slices.ContainsFunc(held, func(e ast.Expr) bool {
		if text, ok := ast.Unparen(e).(*ast.TypeAssertExpr); ok {
			e = text.X
		}

		call, ok := ast.Unparen(e).(*ast.CallExpr)

		return !ok || !typeutil.IsMethod(typeutil.CalleeFunc(s.Info, call), "golang.org/x/oauth2", "Token", "Extra") ||
			s.Text(call.Args[0]) != "id_token"
	})
}

func saysUnverified(s *httpreq.Scope) bool {
	fn, ok := s.Decl.(*ast.FuncDecl)

	return ok && unverified.MatchString(fn.Name.Name)
}

// isVerifiedToo reports whether the declaration also checks the token that call
// reads, on the same way through it. In if err != nil { ParseUnverified(…) } the
// check has just failed.
func isVerifiedToo(s *httpreq.Scope, call *ast.CallExpr, token ast.Expr) bool {
	facts := s.When(call)

	for other, fn := range s.Calls {
		isCheck := fn.Pkg() != nil && jwtPackage.MatchString(fn.Pkg().Path()) && parses.MatchString(fn.Name()) ||
			verifiesToken(fn)

		if isCheck && s.Together(call, other) && slices.ContainsFunc(append(slices.Clone(other.Args), receiver(other)), func(e ast.Expr) bool {
			return e != nil && types.ExprString(e) == types.ExprString(token)
		}) && !slices.ContainsFunc(facts, func(f httpreq.Fact) bool { return s.Failed(f) == other }) {
			return true
		}
	}

	return false
}

// verifiesToken reports a function whose name says that it checks the signature: verify,
// Validate, verifyIDToken. One such as verifyNotRevoked asks something else.
func verifiesToken(fn *types.Func) bool {
	words := typeutil.Words(fn.Name())
	has := func(list []string) bool {
		return slices.ContainsFunc(words[1:], func(word string) bool { return slices.Contains(list, word) })
	}

	return (words[0] == "verify" || words[0] == "validate") && !httpreq.IsShape(fn) && (len(words) == 1 || has(ofToken) && !has(ofOther))
}

func receiver(call *ast.CallExpr) ast.Expr {
	if sel, ok := ast.Unparen(call.Fun).(*ast.SelectorExpr); ok {
		return sel.X
	}

	return nil
}

// hasNoEnd reports claims that are written here, all of them, and say nothing of when the token ends.
func hasNoEnd(s *httpreq.Scope, claims ast.Expr, seen map[ast.Expr]bool) bool {
	if addr, ok := ast.Unparen(claims).(*ast.UnaryExpr); ok && addr.Op == token.AND {
		claims = addr.X
	}

	held := s.Held(claims)
	if len(held) != 1 || seen[held[0]] || setsEnd(s, claims) {
		return false
	}

	seen[held[0]] = true

	lit := literal(held[0])
	if lit == nil {
		return false
	}

	if _, ok := typeutil.Under[*types.Map](s.Info.TypeOf(lit)); ok {
		return !slices.ContainsFunc(lit.Elts, func(e ast.Expr) bool {
			kv, ok := e.(*ast.KeyValueExpr)

			return !ok || s.Text(kv.Key) == "exp" || s.Text(kv.Key) == ""
		})
	}

	return structHasNoEnd(s, lit, seen)
}

// structHasNoEnd looks for ExpiresAt in a struct, and in the claims that it embeds.
func structHasNoEnd(s *httpreq.Scope, lit *ast.CompositeLit, seen map[ast.Expr]bool) bool {
	st, ok := typeutil.Under[*types.Struct](s.Info.TypeOf(lit))
	if !ok || !canEnd(s.Info.TypeOf(lit)) {
		return false // it says elsewhere when it ends
	}

	for i, value := range lit.Elts {
		field := st.Field(min(i, st.NumFields()-1))

		if kv, ok := value.(*ast.KeyValueExpr); ok {
			name, _ := kv.Key.(*ast.Ident)
			field, _ = s.Info.ObjectOf(name).(*types.Var)
			value = kv.Value
		}

		switch {
		case field == nil || field.Name() == "ExpiresAt":
			return false
		case field.Embedded() && canEnd(field.Type()):
			return hasNoEnd(s, value, seen)
		}
	}

	return true
}

// canEnd reports a type with the field ExpiresAt, also in one that it embeds.
func canEnd(t types.Type) bool {
	obj, _, _ := types.LookupFieldOrMethod(t, true, nil, "ExpiresAt")
	end, ok := obj.(*types.Var)

	return ok && end.IsField()
}

// setsEnd reports claims.ExpiresAt = …, claims["exp"] = …, claims[k] = v, and a
// function or a method that gets the claims and may set it, anywhere in the declaration.
func setsEnd(s *httpreq.Scope, claims ast.Expr) bool {
	name, ok := ast.Unparen(claims).(*ast.Ident)
	if !ok {
		return false
	}

	for call, fn := range s.Calls {
		if fn.Name() != "NewWithClaims" && maySetEnd(s, call, fn, func(e ast.Expr) bool { return uses(s, e, name) }) {
			return true
		}

		if on := receiver(call); on != nil && changes(fn) && uses(s, on, name) {
			return true
		}
	}

	return assigns(s, func(to ast.Expr) bool {
		switch to := to.(type) {
		case *ast.SelectorExpr:
			return (to.Sel.Name == "ExpiresAt" || canEnd(s.Info.TypeOf(to))) && uses(s, to.X, name)
		case *ast.IndexExpr:
			return maySetExp(s, to) && uses(s, to.X, name)
		}

		return false
	})
}

// maySetEnd reports a call that can give an end to what isIt knows, among its arguments. It gets a pointer or a
// map, and its body, when the package has it, does more than read.
func maySetEnd(s *httpreq.Scope, call *ast.CallExpr, fn *types.Func, isIt func(ast.Expr) bool) bool {
	if fn.Pkg() != nil && prints.MatchString(fn.Pkg().Path()) {
		return false
	}

	body := s.Body(fn)
	if body == nil {
		return !reads.MatchString(fn.Name()) && slices.ContainsFunc(call.Args, func(e ast.Expr) bool { return isIt(e) && isShared(s.Info.TypeOf(e)) })
	}

	params := fn.Signature().Params()

	return slices.ContainsFunc(call.Args, func(e ast.Expr) bool {
		at := min(slices.Index(call.Args, e), params.Len()-1)

		return isIt(e) && isShared(s.Info.TypeOf(e)) && writes(s, body, params.At(at))
	})
}

// isShared reports a type through which a function changes the caller's value.
func isShared(t types.Type) bool {
	_, isPointer := typeutil.Under[*types.Pointer](t)
	_, isMap := typeutil.Under[*types.Map](t)

	return isPointer || isMap || types.IsInterface(t)
}

// writes reports a function that writes into its parameter, or hands it to another one that may.
func writes(s *httpreq.Scope, body *ast.FuncDecl, param *types.Var) bool {
	isParam := func(e ast.Expr) bool { return e != nil && typeutil.Uses(s.Info, e, param) }

	for n := range ast.Preorder(body) {
		switch n := n.(type) {
		case *ast.AssignStmt:
			if slices.ContainsFunc(n.Lhs, func(to ast.Expr) bool { return givesEnd(s, ast.Unparen(to), isParam) }) {
				return true
			}
		case *ast.CallExpr:
			fn := typeutil.CalleeFunc(s.Info, n)
			if fn == nil || fn.Pkg() == nil || prints.MatchString(fn.Pkg().Path()) || reads.MatchString(fn.Name()) {
				continue
			}

			if slices.ContainsFunc(n.Args, isParam) || changes(fn) && isParam(receiver(n)) {
				return true
			}
		}
	}

	return false
}

// givesEnd reports a place in what isIt knows that can hold its end: claims.ExpiresAt, token.Claims, claims["exp"], *claims.
func givesEnd(s *httpreq.Scope, to ast.Expr, isIt func(ast.Expr) bool) bool {
	switch to := to.(type) {
	case *ast.SelectorExpr:
		return (to.Sel.Name == "ExpiresAt" || to.Sel.Name == "Claims" || canEnd(s.Info.TypeOf(to))) && isIt(to.X)
	case *ast.IndexExpr:
		return maySetExp(s, to) && isIt(to.X)
	case *ast.StarExpr:
		return isIt(to.X)
	}

	return false
}

// changes reports a method of the program's own that can change the claims it is
// called on: c.setExpiry(ttl). Those of the package, such as GetSubject, only read.
func changes(fn *types.Func) bool {
	recv := fn.Signature().Recv()
	if recv == nil || fn.Pkg() == nil || jwtPackage.MatchString(fn.Pkg().Path()) {
		return false
	}

	_, isPointer := typeutil.Under[*types.Pointer](recv.Type())
	_, isMap := typeutil.Under[*types.Map](recv.Type())

	return isPointer || isMap
}

// maySetExp reports claims["exp"], and claims[k] of a loop that copies others.
func maySetExp(s *httpreq.Scope, to *ast.IndexExpr) bool {
	if s.Info.Types[to.Index].Value != nil {
		return s.Text(to.Index) == "exp"
	}

	m, ok := typeutil.Under[*types.Map](s.Info.TypeOf(to.X))

	return ok && types.IsInterface(m.Elem())
}

// assigns reports whether the declaration assigns to such a place.
func assigns(s *httpreq.Scope, isIt func(ast.Expr) bool) bool {
	for n := range ast.Preorder(s.Decl) {
		if assign, ok := n.(*ast.AssignStmt); ok && slices.ContainsFunc(assign.Lhs, func(to ast.Expr) bool { return isIt(ast.Unparen(to)) }) {
			return true
		}
	}

	return false
}

// staysEndless reports token := jwt.New(method) that is signed here, when nothing here gives it an end.
func staysEndless(s *httpreq.Scope, made *ast.CallExpr) bool {
	isSigned := false
	isIt := func(e ast.Expr) bool { return s.IsMadeOf(e, made) }

	for call, fn := range s.Calls {
		switch {
		case call == made:
		case fn.Name() == "SignedString" && isIt(receiver(call)):
			isSigned = true
		case maySetEnd(s, call, fn, isIt):
			return false
		}
	}

	return isSigned && !assigns(s, func(to ast.Expr) bool {
		switch to := to.(type) {
		case *ast.SelectorExpr:
			return (to.Sel.Name == "ExpiresAt" || to.Sel.Name == "Claims") && isIt(to.X)
		case *ast.IndexExpr:
			return maySetExp(s, to) && isIt(to.X)
		}

		return false
	})
}

// uses reports whether e is the variable name, or a field of it.
func uses(s *httpreq.Scope, e ast.Expr, name *ast.Ident) bool {
	for {
		switch x := ast.Unparen(e).(type) {
		case *ast.SelectorExpr:
			e = x.X
		case *ast.UnaryExpr:
			e = x.X
		case *ast.Ident:
			return s.Info.ObjectOf(x) == s.Info.ObjectOf(name)
		default:
			return false
		}
	}
}

func literal(e ast.Expr) *ast.CompositeLit {
	if addr, ok := ast.Unparen(e).(*ast.UnaryExpr); ok {
		e = addr.X
	}

	lit, _ := ast.Unparen(e).(*ast.CompositeLit)

	return lit
}
