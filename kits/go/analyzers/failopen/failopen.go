// Package failopen reports a function that answers whether someone may do
// something, and answers yes when the check itself failed:
//
//	func isAdmin(id string) bool {
//		ok, err := roles.Has(id, "admin")
//		if err != nil {
//			return true
//		}
//		return ok
//	}
//
// It reads the name: a word such as admin, allowed, access or verify makes a
// function such a question, unless its yes means no: isTokenExpired, needsAuth,
// accessDenied. A limiter that lets a caller through while its store is down
// does so on purpose, and passes. So does an error that is an answer, such as
// sql.ErrNoRows.
//
// The same in a middleware that is named for whom it lets through, such as
// requireAdmin or MembersOnly, and in one named for the sign-in, such as
// AuthMiddleware, that turns others away: it reports next.ServeHTTP(w, r) after
// an error. One that only looks who is there, such as withSession, may go on.
package failopen

import (
	"go/ast"
	"go/token"
	"go/types"
	"slices"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

var (
	rightWords = []string{
		"access", "admin", "allow", "allowed", "allows", "auth", "authenticated", "authorize", "authorized",
		"permission", "permissions", "permit", "permitted", "signature", "trusted", "verified", "verify",
	}
	// people counts at the end of a name: isTeamMember asks who someone is, memberPresent doesn't.
	people = []string{"member", "owner"}
	// held counts after has: hasRole, and not hasRows.
	held = []string{"privilege", "privileges", "right", "rights", "role", "roles", "scope", "scopes"}
	// acts counts right after can, or at the end when who comes after can: canEditPost and canUserEdit, and not
	// canRetry or canParseList.
	acts = []string{
		"act", "approve", "assign", "change", "comment", "create", "delete", "do", "download", "edit", "export", "invite", "join",
		"list", "manage", "modify", "open", "perform", "post", "publish", "read", "refund", "remove", "see", "send", "transfer",
		"update", "upload", "use", "view", "withdraw", "write",
	}
	// who does it, in canUserEdit and canTeamMemberDelete.
	who = []string{
		"account", "actor", "anyone", "author", "caller", "current", "customer", "editor", "employee", "everyone", "guest",
		"manager", "member", "moderator", "org", "organization", "owner", "role", "staff", "team", "tenant", "user", "viewer", "visitor",
	}
	// noWords turn the answer around: isTokenExpired says yes to keep someone out.
	noWords = []string{
		"blocked", "denied", "denies", "deny", "disabled", "expired", "forbidden", "invalid", "locked", "missing", "need", "needed",
		"needs", "no", "not", "refused", "rejected", "require", "required", "requires", "revoked", "unauthenticated", "unauthorized", "untrusted",
	}
	limitWords = []string{"cache", "limit", "limited", "limiter", "quota", "rate", "retry", "throttle"}

	// demands begins the name of a middleware that lets only some people through, and only ends it.
	demands = []string{"enforce", "ensure", "must", "only", "require", "requires"}
	// signIn is what such a name speaks of: requireAdmin, and not requireJSON.
	signIn = []string{
		"access", "account", "admin", "admins", "auth", "authed", "authenticate", "authenticated", "authentication", "authorization",
		"authorize", "authorized", "jwt", "login", "member", "members", "owner", "owners", "permission", "permissions", "role", "roles",
		"scope", "session", "signature", "signed", "staff", "token", "user", "users", "verified",
	}
	// anyone says that a visitor may go on: requireGuest, optionalAuth.
	anyone = []string{"anonymous", "guest", "maybe", "optional", "public", "try", "visitor"}

	goOns = []string{"Next", "ServeHTTP", "next"}
)

// Analyzer reports a check of someone's rights that says yes when it fails.
var Analyzer = &analysis.Analyzer{
	Name: "failopen",
	Doc:  "report a check of someone's rights that answers yes when the check itself failed",
	Run:  run,
}

func run(pass *analysis.Pass) (any, error) {
	httpreq.Decls(pass, func(s *httpreq.Scope) {
		for n := range ast.Preorder(s.Decl) {
			switch n := n.(type) {
			case *ast.FuncDecl:
				if fn, ok := s.Info.Defs[n.Name].(*types.Func); ok && n.Body != nil {
					check(pass, s, question{n.Name.Name, fn.Signature(), n.Type, n.Body})
				}
			case *ast.AssignStmt:
				for i, e := range n.Rhs {
					checkLiteral(pass, s, n.Lhs[i], e)
				}
			case *ast.ValueSpec:
				for i, e := range n.Values {
					checkLiteral(pass, s, n.Names[i], e)
				}
			case *ast.KeyValueExpr:
				checkLiteral(pass, s, n.Key, n.Value)
			}
		}
	})

	return nil, nil
}

func checkLiteral(pass *analysis.Pass, s *httpreq.Scope, key, value ast.Expr) {
	fn, ok := ast.Unparen(value).(*ast.FuncLit)
	name, named := key.(*ast.Ident)
	if ok && named {
		if sig, ok := s.Info.TypeOf(fn).(*types.Signature); ok {
			check(pass, s, question{name.Name, sig, fn.Type, fn.Body})
		}
	}
}

// question is a function and its name.
type question struct {
	name string
	sig  *types.Signature
	typ  *ast.FuncType
	body *ast.BlockStmt
}

func check(pass *analysis.Pass, s *httpreq.Scope, q question) {
	var yes []ast.Node

	switch {
	case q.asksRight():
		yes = saysYes(s, q)
	case q.isGuard(s):
		yes = goesOn(s, q)
	}

	for _, n := range yes {
		pass.Reportf(n.Pos(), "%s says yes when the check itself failed, "+
			"so whoever can make it fail gets in: refuse, and log the error", q.name)
	}
}

func isOneOf(list []string) func(string) bool {
	return func(word string) bool { return slices.Contains(list, word) }
}

// asksRight reports a function that returns a bool, or a bool and an error, and is
// named for what someone may do.
func (q question) asksRight() bool {
	results := q.sig.Results()
	if results.Len() == 0 || results.Len() > 2 || results.Len() == 2 && !isError(results.At(1).Type()) {
		return false
	}

	if b, ok := typeutil.Under[*types.Basic](results.At(0).Type()); !ok || b.Kind() != types.Bool {
		return false
	}

	words := typeutil.Words(q.name)
	first, last := words[0], words[len(words)-1]

	if last == "error" || first == "should" && last == "auth" || slices.Contains(words, "access") && slices.Contains(words, "log") && last == "enabled" {
		return false
	}

	asks := slices.ContainsFunc(words, isOneOf(rightWords)) || first == "is" && slices.Contains(people, last) ||
		first == "has" && slices.Contains(held, last) || first == "can" && len(words) > 1 && (slices.Contains(acts, words[1]) || slices.Contains(who, words[1]) && slices.Contains(acts, last))
	if !asks || slices.ContainsFunc(words, isOneOf(noWords)) || slices.ContainsFunc(words, isOneOf(limitWords)) {
		return false
	}

	// rateLimiter.Allow, and not permissionCache.IsAdmin.
	recv := q.sig.Recv()

	return recv == nil || !slices.ContainsFunc(typeutil.Words(typeutil.TypeName(recv.Type())), func(word string) bool {
		return word != "cache" && slices.Contains(limitWords, word)
	})
}

// isGuard reports a middleware that lets only some people through.
func (q question) isGuard(s *httpreq.Scope) bool {
	words := typeutil.Words(q.name)
	if !slices.ContainsFunc(words, isOneOf(signIn)) || slices.ContainsFunc(words, isOneOf(anyone)) {
		return false
	}

	// ensureSession and ensureToken make one.
	if words[0] == "ensure" && (slices.Contains(words, "session") || slices.Contains(words, "token")) {
		return false
	}

	return slices.Contains(demands, words[0]) || words[len(words)-1] == "only" || turnsAway(s, q.body)
}

// turnsAway reports a handler that answers 401 or 403, or that goes on only for some.
func turnsAway(s *httpreq.Scope, body *ast.BlockStmt) bool {
	for n := range ast.Preorder(body) {
		switch n := n.(type) {
		case ast.Expr:
			if value := s.Info.Types[n].Value; value != nil && (value.ExactString() == "401" || value.ExactString() == "403") {
				return true
			}
		case *ast.IfStmt: // the next handler, asked for only after a yes
			if handsOn(n.Body.List) != nil && !httpreq.Leaves(n.Body.List) && n.Else == nil {
				return true
			}
		}
	}

	return false
}

func isError(t types.Type) bool { return types.Identical(t, types.Universe.Lookup("error").Type()) }

// saysYes returns each return true, return true, nil and return err != nil || ok
// that runs after a failure.
func saysYes(s *httpreq.Scope, q question) []ast.Node {
	var yes []ast.Node

	ast.Inspect(q.body, func(n ast.Node) bool {
		switch n := n.(type) {
		case *ast.FuncLit:
			return false
		case *ast.ReturnStmt:
			if len(n.Results) == 0 && q.keepsYes(s, n) || len(n.Results) > 0 && !(len(n.Results) == 2 && !s.Info.Types[n.Results[1]].IsNil()) &&
				(q.returnsYes(s, n) || orFailed(s, n.Results[0])) {
				yes = append(yes, n)
			}
		case *ast.AssignStmt: // allowed = true, for the result (allowed bool)
			if len(n.Lhs) == 1 && len(n.Rhs) == 1 && q.isResult(s, n.Lhs[0]) && typeutil.IsTrue(s.Info, n.Rhs[0]) && isAfterFailure(s, n) {
				yes = append(yes, n)
			}
		}

		return true
	})

	return yes
}

// returnsYes also follows a local set to true in the failure branch.
func (q question) returnsYes(s *httpreq.Scope, ret *ast.ReturnStmt) bool {
	e := ret.Results[0]
	if typeutil.IsTrue(s.Info, e) {
		return isAfterFailure(s, ret)
	}
	v := s.Var(e)
	if v == nil || v.Pos() < q.body.Pos() || !s.StartsHere(v) {
		return false
	}
	given := s.Given(v)
	for _, value := range given {
		if value.Pos() < ret.Pos() && typeutil.IsTrue(s.Info, value) && s.Together(value, ret) && !q.isReplaced(s, v, value, ret) &&
			(isAfterFailure(s, value) || len(given) == 1 && isAfterFailure(s, ret)) {
			return true
		}
	}
	return false
}

// keepsYes reports a return alone, after a failure, when the result (allowed bool) was set to true before the check
// and to nothing else. With an error beside it, the caller hears of the failure.
func (q question) keepsYes(s *httpreq.Scope, ret *ast.ReturnStmt) bool {
	results := q.typ.Results
	if results.NumFields() != 1 || !isAfterFailure(s, ret) {
		return false
	}

	v := s.Var(results.List[0].Names[0])
	before := slices.DeleteFunc(slices.Clone(s.Given(v)), func(value ast.Expr) bool { return value.Pos() > ret.Pos() })

	return len(before) > 0 && s.StartsHere(v) && !slices.ContainsFunc(before, func(value ast.Expr) bool {
		return !typeutil.IsTrue(s.Info, value) || !s.Together(value, ret) || isAfterFailure(s, value)
	})
}

// isReplaced reports whether every way from value to ret gives v another answer, one that isn't made of the first:
// ok = cached(), and not ok = ok || cached(). A break, a continue or a goto on the way can jump over it.
func (q question) isReplaced(s *httpreq.Scope, v *types.Var, value ast.Expr, ret *ast.ReturnStmt) bool {
	for n := range ast.Preorder(q.body) {
		var list []ast.Stmt

		switch n := n.(type) {
		case *ast.BlockStmt:
			list = n.List
		case *ast.CaseClause:
			list = n.Body
		case *ast.CommClause:
			list = n.Body
		}

		if !contains(n, value) && !contains(n, ret) {
			continue
		}

		if slices.ContainsFunc(list, func(stmt ast.Stmt) bool {
			if labeled, ok := stmt.(*ast.LabeledStmt); ok {
				stmt = labeled.Stmt
			}

			assign, ok := stmt.(*ast.AssignStmt)

			return ok && value.End() <= assign.Pos() && assign.End() <= ret.Pos() &&
				slices.ContainsFunc(assign.Lhs, func(to ast.Expr) bool { return s.Var(to) == v }) &&
				!slices.ContainsFunc(assign.Rhs, func(from ast.Expr) bool { return typeutil.Uses(s.Info, from, v) }) &&
				!s.Skips(value, assign)
		}) {
			return true
		}
	}

	return false
}

func contains(around, n ast.Node) bool { return around.Pos() <= n.Pos() && n.End() <= around.End() }

func isAfterFailure(s *httpreq.Scope, n ast.Node) bool {
	facts := s.When(n)

	// In if err != nil { if errors.Is(err, sql.ErrNoRows) { return true } } the error is an answer.
	return slices.ContainsFunc(facts, func(f httpreq.Fact) bool { return s.Failed(f) != nil }) &&
		!slices.ContainsFunc(facts, s.IsAnswer)
}

// orFailed reports err != nil || ok.
func orFailed(s *httpreq.Scope, e ast.Expr) bool {
	b, ok := ast.Unparen(e).(*ast.BinaryExpr)

	return ok && b.Op == token.LOR && slices.ContainsFunc([]ast.Expr{b.X, b.Y}, func(side ast.Expr) bool {
		return s.Failed(httpreq.Fact{Cond: side, Is: true}) != nil || orFailed(s, side)
	})
}

func (q question) isResult(s *httpreq.Scope, e ast.Expr) bool {
	v := s.Var(e)

	return v != nil && q.typ.Results.Pos() <= v.Pos() && v.Pos() < q.typ.Results.End()
}

// goesOn returns each statement that hands the request to the next handler after
// a failure: next.ServeHTTP(w, r), c.Next() and next(c).
func goesOn(s *httpreq.Scope, q question) []ast.Node {
	var on []ast.Node

	for n := range ast.Preorder(q.body) {
		switch n := n.(type) {
		case *ast.ExprStmt, *ast.ReturnStmt:
			if stmt, _ := n.(ast.Stmt); handsOn([]ast.Stmt{stmt}) != nil && isAfterFailure(s, n) {
				on = append(on, n)
			}
		case *ast.BlockStmt:
			on = append(on, fallsThrough(s, n.List)...)
		case *ast.CaseClause:
			on = append(on, fallsThrough(s, n.Body)...)
		}
	}

	return on
}

// fallsThrough finds the next handler below
//
//	if err != nil { log.Print(err) } else if !ok { refuse(w); return }
//
// when nothing between the two asks once more.
func fallsThrough(s *httpreq.Scope, list []ast.Stmt) []ast.Node {
	hasFailed := false

	for _, stmt := range list {
		if branch, ok := stmt.(*ast.IfStmt); ok {
			isFailure := s.Failed(httpreq.Fact{Cond: branch.Cond, Is: true}) != nil
			leaves := httpreq.Leaves(branch.Body.List)

			switch {
			case isFailure:
				hasFailed = !leaves && handsOn(branch.Body.List) == nil
			case leaves && asksMore(s, branch.Cond):
				hasFailed = false
			}

			continue
		}

		if on := handsOn([]ast.Stmt{stmt}); on != nil && hasFailed {
			return []ast.Node{on}
		}
	}

	return nil
}

// asksMore reports a condition that can be about the caller: !ok, !isMember(r), and not r.Method == "OPTIONS".
func asksMore(s *httpreq.Scope, cond ast.Expr) bool {
	for n := range ast.Preorder(cond) {
		switch n := n.(type) {
		case *ast.CallExpr:
			return true
		case *ast.Ident:
			if v := s.Var(n); v != nil && !v.IsField() && !httpreq.IsRequest(v.Type()) {
				return true
			}
		}
	}

	return false
}

// handsOn returns the statement of body that hands the request to the next handler, or nil.
func handsOn(body []ast.Stmt) ast.Node {
	for _, stmt := range body {
		var e ast.Expr

		switch stmt := stmt.(type) {
		case *ast.ExprStmt:
			e = stmt.X
		case *ast.ReturnStmt:
			if len(stmt.Results) == 1 {
				e = stmt.Results[0]
			}
		}

		if call, ok := ast.Unparen(e).(*ast.CallExpr); ok {
			if name := typeutil.UsedIdent(call.Fun); name != nil && slices.Contains(goOns, name.Name) {
				return stmt
			}
		}
	}

	return nil
}
