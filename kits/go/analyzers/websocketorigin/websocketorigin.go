// Package websocketorigin reports github.com/coder/websocket (the kit's
// WebSocket pick) Accept options that accept a handshake from every origin.
//
// Accept rejects a cross-origin browser handshake by default, and accepts one
// with no Origin header, which comes from a client that is not a browser
// (coder/websocket v1.8.17 accept.go:117, 229-233). CORS does not apply to a
// WebSocket, so a server that accepts every origin lets any web page open the
// socket with a visitor's cookies (cross-site WebSocket hijacking). Two
// settings do that: InsecureSkipVerify set to true, and a pattern in
// OriginPatterns that matches a site that anyone can register, such as "*",
// "https://*", "*:3000", "*.com", "*example.com" and "*-app.co.uk". The package's own docs warn against "*"
// (accept.go:31-54). "*.example.com" and "chrome-extension://*" pass.
// A constant is reported, also in a variable; a value read or picked at run time
// is not. Test files are skipped.
package websocketorigin

import (
	"go/ast"
	"go/types"
	"path"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

const coderPath = "github.com/coder/websocket"

// Analyzer reports coder/websocket Accept options that turn off the Origin check.
var Analyzer = &analysis.Analyzer{
	Name: "websocketorigin",
	Doc:  "report coder/websocket AcceptOptions that accept every origin",
	Run:  run,
}

func run(pass *analysis.Pass) (any, error) {
	httpreq.Decls(pass, func(s *httpreq.Scope) {
		for n := range ast.Preorder(s.Decl) {
			switch n := n.(type) {
			case *ast.KeyValueExpr:
				if key, ok := n.Key.(*ast.Ident); ok {
					check(pass, s, key, n.Value)
				}
			case *ast.AssignStmt:
				for i, lhs := range n.Lhs {
					if sel, ok := lhs.(*ast.SelectorExpr); ok && len(n.Lhs) == len(n.Rhs) {
						check(pass, s, sel.Sel, n.Rhs[i])
					}
				}
			}
		}
	})

	return nil, nil
}

// check reports value when it is set on an AcceptOptions field and accepts every origin.
func check(pass *analysis.Pass, s *httpreq.Scope, name *ast.Ident, value ast.Expr) {
	field, ok := s.Info.Uses[name].(*types.Var)
	if !ok || field.Pkg() == nil || field.Pkg().Path() != coderPath {
		return
	}

	switch {
	case name.Name == "InsecureSkipVerify" && s.Always(value, func(e ast.Expr) bool { return typeutil.IsTrue(s.Info, e) }):
		pass.Reportf(value.Pos(), "InsecureSkipVerify turns off Accept's Origin check, so any web page can open this socket "+
			"with a visitor's cookies (cross-site WebSocket hijacking). List the origins that may connect in OriginPatterns; "+
			"a client with no Origin header, which is not a browser, is accepted already")
	case name.Name == "OriginPatterns":
		var open string

		if s.Always(value, func(e ast.Expr) bool { open = openPattern(s, e); return open != "" }) {
			pass.Reportf(value.Pos(), "OriginPatterns %q accepts a site that anyone can register, so any web page can open this socket "+
				"with a visitor's cookies (cross-site WebSocket hijacking). List the origins that may connect", open)
		}
	}
}

// openPattern returns the pattern of a list, or of append(list, pattern), that lets a stranger in, or "".
func openPattern(s *httpreq.Scope, e ast.Expr) string {
	switch e := ast.Unparen(e).(type) {
	case *ast.CompositeLit:
		return firstOpen(s, e.Elts)
	case *ast.CallExpr:
		fn, ok := ast.Unparen(e.Fun).(*ast.Ident)
		if !ok || s.Info.Uses[fn] != types.Universe.Lookup("append") {
			return ""
		}

		if open := openPattern(s, e.Args[0]); open != "" {
			return open
		}

		if e.Ellipsis.IsValid() {
			return openPattern(s, e.Args[1])
		}

		return firstOpen(s, e.Args[1:])
	}

	return ""
}

func firstOpen(s *httpreq.Scope, patterns []ast.Expr) string {
	for _, e := range patterns {
		if pattern := s.Text(e); isOpen(pattern) {
			return pattern
		}
	}

	return ""
}

// strangers are hosts that nobody would put on a list. A pattern that matches one matches any.
var strangers = []string{"k7q3x9zt.com", "k7q3x9zt.net", "www.k7q3x9zt.org"}

var (
	// site is the end of a name that someone registers, such as example.com, -app.com and example.co.uk, and not of
	// one inside of it, such as app.example.com.
	site = regexp.MustCompile(`^[a-z\d-]+\.(?:(?:co|com|net|org)\.[a-z]{2}|[a-z]+)$`)
	// anyStart gives each wildcard at the start of a pattern a text that it matches.
	anyStart = strings.NewReplacer("*", "evil", "?", "x")
)

// isOpen asks path.Match, as the package does: about the host with its port, or about the
// scheme and both when the pattern has a scheme (accept.go:239-261).
func isOpen(pattern string) bool {
	pattern = strings.ToLower(pattern)

	scheme, address, hasScheme := strings.Cut(pattern, "://")
	if !hasScheme {
		scheme, address = "", pattern
	}

	hosts := strangers
	host, port, _ := strings.Cut(address, ":")

	// Anyone can register evilexample.com for *example.com, and nobody else a name under *.example.com.
	if name := strings.TrimLeft(host, "*?"); name != host && site.MatchString(name) {
		hosts = append(slices.Clone(hosts), anyStart.Replace(strings.TrimSuffix(host, name))+name)
	}

	if _, err := strconv.Atoi(port); err != nil {
		port = "3000"
	}

	return slices.ContainsFunc(hosts, func(host string) bool {
		return slices.ContainsFunc([]string{host, host + ":" + port}, func(target string) bool {
			if scheme == "" {
				return matches(pattern, target)
			}

			return matches(pattern, "https://"+target) || matches(pattern, "http://"+target)
		})
	})
}

func matches(pattern, target string) bool {
	ok, err := path.Match(pattern, target)

	return ok && err == nil
}
