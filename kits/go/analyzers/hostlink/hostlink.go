// Package hostlink reports a link whose site comes from the request's own Host
// or X-Forwarded-Host header, and that someone else than the sender gets: a
// link with a token in it, or one that goes into a mail, a message or a page.
// Whoever sends the request writes these headers, so they pick the site that
// the link opens, and a reset link takes its token there.
//
// A redirect back to the sender passes, and so does a host that is held against
// a list first, when an unknown one leaves.
package hostlink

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
	forwarded = []string{"X-Forwarded-Host", "X-Forwarded-Server", "X-Original-Host"}
	secret    = regexp.MustCompile(`(?i)[?&](?:code|key|otp|token)=`)
	// shows names a function that gives the link to someone else, and redirects one that sends it back.
	shows     = regexp.MustCompile(`(?i)body|mail|html|invit|message|notif|send|sms|execute|render`)
	redirects = regexp.MustCompile(`(?i)redirect`)
	verb      = regexp.MustCompile(`%[^a-zA-Z%]*[a-zA-Z]`)
)

// Analyzer reports a link that is built from the request's Host header.
var Analyzer = &analysis.Analyzer{
	Name: "hostlink",
	Doc:  "report a link in a message or a page whose site comes from the request's Host header",
	Run:  run,
}

// link is the whole text of a link, and the request's host in it. In
// u.Host = r.Host the text is what u holds.
type link struct {
	text, host ast.Expr
	in         *types.Var
}

func run(pass *analysis.Pass) (any, error) {
	httpreq.Decls(pass, func(s *httpreq.Scope) {
		links := linksIn(s)
		if len(links) == 0 {
			return
		}

		writes := indexWrites(s)
		shown, sentBack := given(s, shows), given(s, redirects)

		for _, l := range links {
			hasLink := func(e ast.Expr) bool { return holds(s, e, l, writes) }
			if slices.ContainsFunc(shown, hasLink) || secret.MatchString(written(s, l.text)) && !slices.ContainsFunc(sentBack, hasLink) {
				pass.Reportf(l.host.Pos(), "whoever sends the request writes this header, so they pick the site that the link opens: "+
					"take your address from the config, or hold the host against your list first")
			}
		}
	})

	return nil, nil
}

func linksIn(s *httpreq.Scope) []link {
	var links []link

	inside := map[ast.Expr]bool{} // a part of a longer text

	ast.Inspect(s.Decl, func(n ast.Node) bool {
		switch n := n.(type) {
		case *ast.BinaryExpr:
			if n.Op == token.ADD {
				inside[ast.Unparen(n.X)] = true
			}
		case *ast.AssignStmt: // the host of a parsed address
			for i, to := range n.Lhs {
				sel, ok := ast.Unparen(to).(*ast.SelectorExpr)
				if ok && sel.Sel.Name == "Host" && len(n.Rhs) == len(n.Lhs) && typeutil.IsNamedOrPtr(s.Info.TypeOf(sel.X), "net/url", "URL") && isHost(s, n.Rhs[i]) {
					links = append(links, link{n.Rhs[i], n.Rhs[i], s.Var(sel.X)})
				}
			}
		}

		if e, ok := n.(ast.Expr); ok && !inside[e] {
			if host := hostIn(s, e); host != nil {
				links = append(links, link{e, host, nil})
			}
		}

		return true
	})

	return links
}

// hostIn returns the request's host in "https://" + r.Host, in
// fmt.Sprintf("https://%s", r.Host) and in url.URL{Host: r.Host}.
func hostIn(s *httpreq.Scope, e ast.Expr) ast.Expr {
	switch e := e.(type) {
	case *ast.BinaryExpr:
		parts := joined(e)
		if call, ok := ast.Unparen(parts[0]).(*ast.CallExpr); ok && s.IsFiber(call, "BaseURL") {
			return call
		}

		for i, part := range parts[1:] {
			if strings.HasSuffix(s.Text(parts[i]), "://") && isHost(s, part) {
				return part
			}
		}
	case *ast.CallExpr:
		return hostInFormat(s, e)
	case *ast.CompositeLit:
		// In []*url.URL{{Host: host}} the inner literal has the pointer's type.
		if !typeutil.IsNamedOrPtr(s.Info.TypeOf(e), "net/url", "URL") {
			return nil
		}

		for _, field := range e.Elts {
			if kv, ok := field.(*ast.KeyValueExpr); ok && types.ExprString(kv.Key) == "Host" && isHost(s, kv.Value) {
				return kv.Value
			}
		}
	}

	return nil
}

// hostInFormat reads fmt.Sprintf(format, …) and fmt.Fprintf(w, format, …).
func hostInFormat(s *httpreq.Scope, call *ast.CallExpr) ast.Expr {
	args := call.Args

	switch fn := typeutil.CalleeFunc(s.Info, call); {
	case typeutil.IsFunc(fn, "fmt", "Fprintf") && len(args) > 1:
		args = args[1:]
	case !typeutil.IsFunc(fn, "fmt", "Sprintf") || len(args) == 0:
		return nil
	}

	format := strings.ReplaceAll(s.Text(args[0]), "%%", "  ")
	for i, at := range verb.FindAllStringIndex(format, -1) {
		if strings.HasSuffix(format[:at[0]], "://") && i+1 < len(args) && isHost(s, args[i+1]) {
			return args[i+1]
		}
	}

	return nil
}

// joined returns a, b and c of a + b + c.
func joined(e ast.Expr) []ast.Expr {
	if b, ok := ast.Unparen(e).(*ast.BinaryExpr); ok && b.Op == token.ADD {
		return append(joined(b.X), joined(b.Y)...)
	}

	return []ast.Expr{e}
}

// isHost reports r.Host and the headers in which a proxy hands it on, unless it was checked by then.
func isHost(s *httpreq.Scope, e ast.Expr) bool {
	from := s.Read(e)
	if from == nil || s.IsChecked(e) {
		return false
	}

	if sel, ok := from.(*ast.SelectorExpr); ok {
		return sel.Sel.Name == "Host" && typeutil.IsNamedOrPtr(s.Info.TypeOf(sel.X), "net/http", "Request")
	}

	call, ok := from.(*ast.CallExpr)

	return ok && s.IsFiber(call, "Hostname") || slices.Contains(forwarded, s.HeaderRead(from))
}

// written returns the constant parts of a link's text.
func written(s *httpreq.Scope, link ast.Expr) string {
	var b strings.Builder

	ast.Inspect(link, func(n ast.Node) bool {
		if e, ok := n.(ast.Expr); ok {
			b.WriteString(s.Text(e))
		}

		return true
	})

	return b.String()
}

// given returns what the declaration hands to the functions of such a name. A
// redirect gives the link to nobody else, whatever its name says: sendRedirect.
func given(s *httpreq.Scope, name *regexp.Regexp) []ast.Expr {
	var args []ast.Expr

	ast.Inspect(s.Decl, func(n ast.Node) bool {
		if call, ok := n.(*ast.CallExpr); ok {
			if to := typeutil.UsedIdent(call.Fun); to != nil && name.MatchString(to.Name) && (name == redirects || !redirects.MatchString(to.Name)) {
				args = append(args, call.Args...)
			}
		}

		return true
	})

	return args
}

// holds reports whether e is made of the link, also through data["Link"] = link.
func holds(s *httpreq.Scope, e ast.Expr, l link, writes map[*types.Var][]ast.Expr) bool {
	if s.IsMadeOf(e, l.text) {
		return true
	}

	found := false

	for n := range ast.Preorder(e) {
		if id, ok := n.(*ast.Ident); ok && !found {
			v := s.Var(id)
			found = v != nil && (v == l.in || slices.ContainsFunc(writes[v], func(value ast.Expr) bool { return s.IsMadeOf(value, l.text) }))
		}
	}

	return found
}

// indexWrites reads data["Link"] = link and data.Link = link once for all links and calls.
func indexWrites(s *httpreq.Scope) map[*types.Var][]ast.Expr {
	writes := map[*types.Var][]ast.Expr{}
	for n := range ast.Preorder(s.Decl) {
		a, ok := n.(*ast.AssignStmt)
		if !ok || len(a.Lhs) != len(a.Rhs) {
			continue
		}
		for i, lhs := range a.Lhs {
			var target ast.Expr
			switch to := ast.Unparen(lhs).(type) {
			case *ast.IndexExpr:
				target = to.X
			case *ast.SelectorExpr:
				target = to.X
			default:
				continue
			}
			if v := s.Var(target); v != nil {
				writes[v] = append(writes[v], a.Rhs[i])
			}
		}
	}
	return writes
}
