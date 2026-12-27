// Package plainhttp reports a request to another machine over http:// or
// ws://, where everyone on the way can read and change it. An address inside
// one machine or one network passes: localhost, a name without a dot, a private
// or link-local address, and names under .internal, .local, .test and the like.
//
// It reads an address that is written in the code, whole or up to the end of its
// host. One that comes from the config is the program's owner's choice.
package plainhttp

import (
	"go/ast"
	"go/token"
	"go/types"
	"net/netip"
	"regexp"
	"slices"
	"strings"

	"golang.org/x/tools/go/analysis"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/httpreq"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

var (
	// plain is the start of an address without encryption, and what comes after its
	// host. The first name of a host may be one that the code doesn't show: %.example.com.
	plain = regexp.MustCompile(`(?i)^(http|ws)://(?:[^/?#@]*@)?(\[[^\]]*\]|(?:%\.)?[^/:?#%]+)([/:?#]|$)`)
	// ownNames are names inside one machine or one network, a cluster's namespaces included: prometheus.monitoring.
	ownNames = regexp.MustCompile(`(?i)^(?:[^.]*|.*\.(?:arpa|consul|corp|default|home|internal|intranet|lan|local|localdomain|localhost|logging|monitoring|observability|prod|production|staging|svc|test|[a-z]+-[a-z-]+))$`)
	// carrierNetwork is what clouds and VPNs use inside, beside the private addresses.
	carrierNetwork = netip.MustParsePrefix("100.64.0.0/10")

	verb = regexp.MustCompile(`%[^a-zA-Z%]*[a-zA-Z]`)

	opens = []string{"Dial", "DialContext", "Get", "Head", "NewRequest", "NewRequestWithContext", "Post", "PostForm"}
	// clients are the packages whose functions send a request to the address they get.
	clients = []string{"net/http", "github.com/coder/websocket", "github.com/gorilla/websocket", "github.com/hashicorp/go-retryablehttp"}
)

// Analyzer reports a request to another machine without encryption.
var Analyzer = &analysis.Analyzer{
	Name: "plainhttp",
	Doc:  "report a request to another machine over http:// or ws://",
	Run:  run,
}

func run(pass *analysis.Pass) (any, error) {
	httpreq.Decls(pass, func(s *httpreq.Scope) {
		for call, fn := range s.Calls {
			if fn.Pkg() == nil || !slices.Contains(clients, fn.Pkg().Path()) || !slices.Contains(opens, fn.Name()) {
				continue
			}

			for i, arg := range call.Args {
				if !isAddress(fn, i) {
					continue
				}

				if m := plain.FindStringSubmatch(start(s, arg, map[ast.Expr]bool{})); len(m) > 0 && !isInside(m[2]) {
					pass.Reportf(arg.Pos(), "everyone between here and %s can read and change this, tokens and card numbers included: use %ss://",
						strings.Replace(m[2], "%", "*", 1), strings.ToLower(m[1]))
				}
			}
		}
	})

	return nil, nil
}

// isAddress reports whether the parameter at i is the address: urlStr, url or u.
func isAddress(fn *types.Func, i int) bool {
	params := fn.Signature().Params()

	return i < params.Len() && strings.HasPrefix(strings.ToLower(params.At(i).Name()), "u")
}

// isInside reports a host inside one machine or one network.
func isInside(host string) bool {
	ip, err := netip.ParseAddr(strings.Trim(host, "[]"))
	if err != nil {
		return ownNames.MatchString(strings.TrimSuffix(host, ".")) // localhost. is localhost
	}

	ip = ip.Unmap() // ::ffff:0.0.0.0 is 0.0.0.0

	return ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsUnspecified() || carrierNetwork.Contains(ip)
}

// start returns the text that an address surely starts with. A part that the code
// doesn't show is a "%", which ends no host.
func start(s *httpreq.Scope, e ast.Expr, seen map[ast.Expr]bool) string {
	if text := s.Text(e); text != "" {
		return text
	}

	e = ast.Unparen(e)
	if seen[e] {
		return "%"
	}

	seen[e] = true

	switch e := e.(type) {
	case *ast.Ident:
		// u += "?page=2" leaves the start as it was.
		held := slices.DeleteFunc(slices.Clone(s.Held(e)), func(held ast.Expr) bool { return s.Var(httpreq.First(held)) == s.Var(e) })
		if len(held) == 1 {
			return start(s, held[0], seen)
		}
	case *ast.BinaryExpr:
		if e.Op == token.ADD {
			return start(s, e.X, seen) + start(s, e.Y, seen)
		}
	case *ast.CallExpr:
		if fn := typeutil.CalleeFunc(s.Info, e); fn != nil && fn.FullName() == "fmt.Sprintf" && len(e.Args) > 1 {
			value := "%"
			if format := s.Text(e.Args[0]); strings.HasPrefix(format, "%") {
				value = start(s, e.Args[1], seen) // "%s/users/%s" starts with its first value
			}

			first, rest, _ := strings.Cut(verb.ReplaceAllString(s.Text(e.Args[0]), "%"), "%")

			return first + value + rest
		}
	}

	return "%"
}
