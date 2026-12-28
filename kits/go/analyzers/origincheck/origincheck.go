// Package origincheck reports two ways to trust a site that nobody named.
//
// A part of a name: strings.HasSuffix(origin, "example.com") also accepts
// https://evil-example.com, and HasPrefix(origin, "https://example.com") accepts
// https://example.com.evil.example. ".example.com" with its dot, on a parsed
// host, passes at its end, and nowhere else. On a host, only HasSuffix is read
// as a check, and not one that only picks a text, such as the name of an icon:
// a strings.Contains(host, "youtube.com") mostly picks a player, and
// strings.Contains(referer, "google.com") counts visits.
//
// An answer for everyone: Access-Control-Allow-Origin set to the Origin of the
// request, with credentials, when nothing holds the origin against a list first.
// Any site then reads the answer with the visitor's cookie. One round of a loop can
// set the one header, and another round the other. The same as options
// of a package: AllowCredentials with an AllowOriginFunc that only says true.
package origincheck

import (
	"go/ast"
	"go/types"
	"regexp"
	"slices"
	"strings"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// site is example.com or https://example.com, with no dot before it and nothing after it.
var site = regexp.MustCompile(`(?i)^(?:https?://)?[a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z][a-z\d-]*$`)

var (
	// openSite is http://localhost with no port yet: http://localhost.evil.example starts with it.
	openSite    = regexp.MustCompile(`(?i)^https?://[a-z\d.-]+$`)
	ownMachine  = regexp.MustCompile(`(?i)^(?:https?://)?(?:localhost|127\.0\.0\.1)$`)
	allowsSite  = regexp.MustCompile(`^AllowOrigin\w*Func$`)
	parts       = []string{"strings.Contains", "strings.HasPrefix", "strings.HasSuffix"}
	originWords = []string{"origin"}
	senderWords = []string{"origin", "referer", "referrer"}
	hostWords   = []string{"host", "hostname"}
)

// Analyzer reports a site that is matched by a part of its name, and CORS that is open to every site.
var Analyzer = &analysis.Analyzer{
	Name: "origincheck",
	Doc:  "report an origin matched by a part of its name, or sent back to every site with credentials",
	Run:  run,
}

func run(pass *analysis.Pass) (any, error) {
	httpreq.Decls(pass, func(s *httpreq.Scope) {
		var (
			opened      []ast.Expr
			withCookies []*ast.CallExpr
			setBy       = map[ast.Expr]*ast.CallExpr{}
		)

		for call, fn := range s.Calls {
			if slices.Contains(parts, fn.FullName()) {
				checkPart(pass, s, call, fn.Name())
			}

			switch name, value := s.HeaderSet(call, fn); name {
			case "Access-Control-Allow-Origin":
				if s.HeaderRead(s.Read(value)) == "Origin" && !s.IsChecked(value) {
					opened = append(opened, value)
					setBy[value] = call
				}
			case "Access-Control-Allow-Credentials":
				if s.Text(value) == "true" {
					withCookies = append(withCookies, call)
				}
			}
		}

		opened = slices.DeleteFunc(opened, func(origin ast.Expr) bool {
			return !slices.ContainsFunc(withCookies, func(call *ast.CallExpr) bool {
				return (s.Together(origin, call) || inRounds(s, setBy[origin], call)) && !s.IsCheckedAt(origin, call)
			})
		})

		for _, options := range optionsIn(s) {
			if options.withCredentials {
				opened = append(opened, options.open...)
			}
		}

		for _, e := range opened {
			pass.Reportf(e.Pos(), "every site may read this answer with the visitor's cookie: hold the origin against your list, "+
				"as in if slices.Contains(allowed, origin), before you send it back, and add Vary: Origin")
		}
	})

	return nil, nil
}

// options are those of a CORS package: whether cookies go along, and the functions that let every site in.
type options struct {
	withCredentials bool
	open            []ast.Expr
}

// optionsIn finds cors.Options{AllowCredentials: true, …} and c.AllowCredentials = true.
func optionsIn(s *httpreq.Scope) map[any]*options {
	found := map[any]*options{}
	set := func(of any, name string, value ast.Expr) {
		if name != "AllowCredentials" && !allowsSite.MatchString(name) {
			return
		}

		if found[of] == nil {
			found[of] = &options{}
		}

		if name == "AllowCredentials" {
			found[of].withCredentials = typeutil.IsTrue(s.Info, value)
		} else if letsAllIn(s, value) {
			found[of].open = append(found[of].open, value)
		}
	}

	owners := ownersIn(s)

	for n := range ast.Preorder(s.Decl) {
		switch n := n.(type) {
		case *ast.CompositeLit:
			var of any = n
			if v := owners[n]; v != nil {
				of = v
			}

			for _, e := range n.Elts {
				if kv, ok := e.(*ast.KeyValueExpr); ok {
					set(of, types.ExprString(kv.Key), kv.Value)
				}
			}
		case *ast.AssignStmt:
			for i, to := range n.Lhs {
				if sel, ok := ast.Unparen(to).(*ast.SelectorExpr); ok && len(n.Rhs) == len(n.Lhs) && s.Var(sel.X) != nil {
					set(s.Var(sel.X), sel.Sel.Name, n.Rhs[i])
				}
			}
		}
	}

	return found
}

// ownersIn returns the variable c for the options of c := cors.Options{…}: the code may set their other fields later.
func ownersIn(s *httpreq.Scope) map[ast.Expr]*types.Var {
	owners := map[ast.Expr]*types.Var{}

	for n := range ast.Preorder(s.Decl) {
		if assign, ok := n.(*ast.AssignStmt); ok && len(assign.Rhs) == 1 {
			given := ast.Unparen(assign.Rhs[0])
			if addr, ok := given.(*ast.UnaryExpr); ok {
				given = ast.Unparen(addr.X)
			}

			owners[given] = s.Var(assign.Lhs[0])
		}
	}

	return owners
}

// letsAllIn reports func(string) bool { return true }, and the name of such a function.
func letsAllIn(s *httpreq.Scope, e ast.Expr) bool {
	var body *ast.BlockStmt

	switch e := ast.Unparen(e).(type) {
	case *ast.FuncLit:
		body = e.Body
	case *ast.Ident:
		if fn, ok := s.Info.Uses[e].(*types.Func); ok && s.Body(fn) != nil {
			body = s.Body(fn).Body
		}
	}

	if body == nil || len(body.List) != 1 {
		return false
	}

	ret, ok := body.List[0].(*ast.ReturnStmt)

	return ok && len(ret.Results) > 0 && typeutil.IsTrue(s.Info, ret.Results[0])
}

func checkPart(pass *analysis.Pass, s *httpreq.Scope, call *ast.CallExpr, method string) {
	for _, name := range textsOf(s, call.Args[1]) {
		whole, hasDot := strings.CutPrefix(name, ".")

		isOpen := site.MatchString(whole) && (!hasDot || method != "HasSuffix") ||
			method == "HasPrefix" && openSite.MatchString(name) || method == "Contains" && ownMachine.MatchString(name)
		if !isOpen || !isSite(s, call, method) {
			continue
		}

		example := name + ".evil.example"
		if hasDot {
			example = "www" + example
		}

		if method == "HasSuffix" {
			example = "evil-" + name
		}

		pass.Reportf(call.Pos(), "strings.%s(…, %q) also accepts a site that someone else can register, such as %s: "+
			"compare the whole origin, or a parsed host with %q and its dot", method, name, example, ".example.com")

		return
	}
}

// textsOf returns the text of e, and each text of a list that e goes through: for _, e := range []string{…}.
func textsOf(s *httpreq.Scope, e ast.Expr) []string {
	if text := s.Text(e); text != "" {
		return []string{text}
	}

	var texts []string

	for _, held := range s.Held(e) {
		for _, list := range s.Held(held) {
			if lit, ok := list.(*ast.CompositeLit); ok {
				for _, item := range lit.Elts {
					texts = append(texts, s.Text(item))
				}
			}
		}
	}

	return texts
}

// isSite reports whether call asks about the site of a request or a URL, by its name.
func isSite(s *httpreq.Scope, call *ast.CallExpr, method string) bool {
	senders := senderWords
	if method == "Contains" {
		senders = originWords
	}

	e := call.Args[0]

	return slices.ContainsFunc(append(s.Held(e), e), func(e ast.Expr) bool {
		words := typeutil.Words(siteName(s, e))
		last := words[len(words)-1]

		return slices.Contains(senders, last) || method == "HasSuffix" && slices.Contains(hostWords, last) && !picksText(s, call)
	})
}

// picksText reports if strings.HasSuffix(host, "github.com") { return "github" }.
func picksText(s *httpreq.Scope, call *ast.CallExpr) bool {
	for n := range ast.Preorder(s.Decl) {
		var body []ast.Stmt

		switch n := n.(type) {
		case *ast.IfStmt:
			if ast.Unparen(n.Cond) == ast.Expr(call) {
				body = n.Body.List
			}
		case *ast.CaseClause:
			if len(n.List) == 1 && ast.Unparen(n.List[0]) == ast.Expr(call) {
				body = n.Body
			}
		}

		if len(body) != 1 {
			continue
		}

		switch stmt := body[0].(type) {
		case *ast.ReturnStmt:
			return len(stmt.Results) == 1 && s.Text(stmt.Results[0]) != ""
		case *ast.AssignStmt:
			return len(stmt.Rhs) == 1 && s.Text(stmt.Rhs[0]) != ""
		}
	}

	return false
}

func siteName(s *httpreq.Scope, e ast.Expr) string {
	if name := s.HeaderRead(e); name != "" {
		return name
	}

	call, ok := ast.Unparen(e).(*ast.CallExpr)
	if ok {
		e = call.Fun
		if len(call.Args) > 0 && !s.Info.Types[call.Fun].IsType() {
			return siteName(s, call.Args[0]) // origin of strings.ToLower(origin)
		}
	}

	if name := typeutil.UsedIdent(e); name != nil {
		return name.Name
	}

	return ""
}
