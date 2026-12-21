// The proxy.go and route.go files here are the examples of
// nextjs.org/docs/app/api-reference/file-conventions/proxy-go and route-go
// (next@16.5.3), formatted. Next requires each convention: a package-level
// Config, a Proxy function, upper-case method names, package route in every
// route folder. None may be reported; the `// want` lines are real findings.
package proxy

import (
	"net/http"

	"nextjs.org/go/proxy"
)

var Config = proxy.Config{
	Matcher: []proxy.Matcher{
		{Source: "/account/:path*"},
		{
			Source: "/special",
			Has:    []proxy.Condition{{Type: "header", Key: "x-special"}},
		},
	},
}

func Proxy(w http.ResponseWriter, r *http.Request) {
	headers := r.Header.Clone()
	headers.Set("Host", r.Host)
	headers.Set("x-proxy", "go")
	headers.Del("x-example")
	proxy.Next(w, proxy.WithRequestHeaders(headers))
}
