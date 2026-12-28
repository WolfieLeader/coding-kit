// Package sharedcache reports an answer that a cache may give to everyone,
// though it is made from what one visitor sent: "Cache-Control: public" or
// s-maxage in a function that also reads a cookie, the sign-in, or the host
// that a proxy hands on. A cache looks at the address alone, so the next visitor
// gets the first one's page.
//
// It passes when Vary names what was read (Cookie, Authorization,
// X-Forwarded-Host), when the header is only set for a visitor who sent none,
// and when a later "private" or "no-store" takes it back.
package sharedcache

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
	shared  = regexp.MustCompile(`(?i)\bpublic\b|\bs-maxage=[1-9]`)
	notKept = regexp.MustCompile(`(?i)\b(?:no-store|private)\b`)
	kept    = regexp.MustCompile(`(?i)\bpublic\b|\b(?:max-age|s-maxage)=[1-9]`)

	// forCaches are the headers that only a shared cache reads.
	forCaches = []string{"Cdn-Cache-Control", "Cloudflare-Cdn-Cache-Control", "Surrogate-Control"}
	proxied   = []string{"X-Forwarded-Host", "X-Forwarded-Proto", "X-Forwarded-Scheme"}
)

// Analyzer reports an answer for one visitor that a shared cache may keep.
var Analyzer = &analysis.Analyzer{
	Name: "sharedcache",
	Doc:  "report Cache-Control: public on an answer that is made from a cookie or a sign-in",
	Run:  run,
}

// header is one that the declaration sets.
type header struct {
	call       *ast.CallExpr
	name, text string // the text is "" when the code doesn't show it
}

// read is a place that looks at the visitor, and the header that it reads.
type read struct {
	call *ast.CallExpr
	name string
}

func run(pass *analysis.Pass) (any, error) {
	httpreq.Decls(pass, func(s *httpreq.Scope) {
		var (
			set   []header
			reads []read
		)

		for call, fn := range s.Calls {
			if name, value := s.HeaderSet(call, fn); name != "" {
				set = append(set, header{call, name, textOf(s, value)})
			}

			if name := readsVisitor(s, call, fn); name != "" {
				reads = append(reads, read{call, name})
			}
		}

		for _, h := range set {
			if isShared(h) && !isTakenBack(s, set, h) && !isForStranger(s, h.call) &&
				slices.ContainsFunc(reads, func(r read) bool { return shapes(s, r, h.call) && !varies(s, set, r) }) {
				pass.Reportf(h.call.Pos(), "this answer is made from what one visitor sent, and a shared cache may give it to the next one: "+
					"send \"private, no-store\", or read no cookie and no such header here")
			}
		}
	})

	return nil, nil
}

// textOf returns the text of a header, also through a variable, and that of
// fmt.Sprintf("public, max-age=%d", ttl).
func textOf(s *httpreq.Scope, value ast.Expr) string {
	if held := s.Held(value); s.Text(value) == "" && len(held) == 1 {
		value = held[0]
	}

	if made, ok := ast.Unparen(value).(*ast.CallExpr); ok && typeutil.IsFunc(typeutil.CalleeFunc(s.Info, made), "fmt", "Sprintf") {
		return strings.ReplaceAll(s.Text(made.Args[0]), "%d", "1")
	}

	return s.Text(value)
}

func isShared(h header) bool {
	switch {
	case notKept.MatchString(h.text):
		return false
	case h.name == "Cache-Control":
		return shared.MatchString(h.text)
	}

	return slices.Contains(forCaches, h.name) && kept.MatchString(h.text)
}

// isTakenBack reports a later header of the same name that says private.
func isTakenBack(s *httpreq.Scope, set []header, h header) bool {
	return slices.ContainsFunc(set, func(later header) bool {
		return later.name == h.name && later.call.Pos() > h.call.Pos() && notKept.MatchString(later.text) && s.Together(h.call, later.call)
	})
}

// shapes reports whether the answer with the header at call may be made from r.
// Sending a visitor on to https:// leaves, and what follows is the same for all.
func shapes(s *httpreq.Scope, r read, call *ast.CallExpr) bool {
	if s.Func(r.call) != s.Func(call) || !s.Together(r.call, call) {
		return false
	}

	return !slices.Contains(proxied, r.name) || !slices.ContainsFunc(s.When(call), func(f httpreq.Fact) bool {
		return s.IsMadeOf(f.Cond, r.call)
	})
}

// varies reports whether a Vary header names what r reads.
func varies(s *httpreq.Scope, set []header, r read) bool {
	return slices.ContainsFunc(set, func(h header) bool {
		return h.name == "Vary" && s.Func(h.call) == s.Func(r.call) &&
			(h.text == "" || h.text == "*" || strings.Contains(strings.ToLower(h.text), strings.ToLower(r.name)))
	})
}

// isForStranger reports whether call only runs for a visitor who sent no cookie and no sign-in.
func isForStranger(s *httpreq.Scope, call *ast.CallExpr) bool {
	return slices.ContainsFunc(s.When(call), func(f httpreq.Fact) bool {
		return f.Says(func(f httpreq.Fact) bool { return saysNobody(s, f) })
	})
}

// saysNobody reads err != nil, session == "" and !ok after a place that looks at the visitor.
func saysNobody(s *httpreq.Scope, f httpreq.Fact) bool {
	b, ok := f.Cond.(*ast.BinaryExpr)
	if !ok {
		return !f.Is && slices.ContainsFunc(s.Held(f.Cond), func(e ast.Expr) bool { return isRead(s, e) })
	}

	if b.Op != token.EQL && b.Op != token.NEQ {
		return false
	}

	isEqual := f.Is == (b.Op == token.EQL)
	if from := s.ErrorOf(b.X); from != nil {
		return !isEqual && s.Info.Types[b.Y].IsNil() && isRead(s, from)
	}

	value := s.Info.Types[b.Y]
	isNothing := value.IsNil() || value.Value != nil && (value.Value.ExactString() == `""` || value.Value.ExactString() == "0")

	return isEqual && isNothing && slices.ContainsFunc(s.Held(b.X), func(e ast.Expr) bool { return isRead(s, e) })
}

// isRead reports whether e is made of a place that looks at the visitor.
func isRead(s *httpreq.Scope, e ast.Expr) bool {
	for n := range ast.Preorder(e) {
		if call, ok := n.(*ast.CallExpr); ok && readsVisitor(s, call, typeutil.CalleeFunc(s.Info, call)) != "" {
			return true
		}
	}

	return false
}

// readsVisitor returns the header with which call tells one visitor from another, or "".
func readsVisitor(s *httpreq.Scope, call *ast.CallExpr, fn *types.Func) string {
	switch name := s.HeaderRead(call); {
	case name == "Authorization" || name == "Cookie" || slices.Contains(proxied, name):
		return name
	case !s.ReadsSignIn(call, fn):
		return ""
	case fn.Name() == "BasicAuth":
		return "Authorization"
	}

	return "Cookie"
}
