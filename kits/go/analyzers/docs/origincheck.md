# origincheck

Compare the whole origin, and answer only the sites that you know.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Always

## Why

`strings.HasSuffix(origin, "example.com")` is also true for `https://evil-example.com`, which anyone can register. And an answer that repeats whatever `Origin` it was sent, with credentials, lets every page on the web read it with your visitor's cookie.

## ❌ Bad

```go
import (
	"net/http"
	"strings"
)

func isOurs(r *http.Request) bool {
	return strings.HasSuffix(r.Header.Get("Origin"), "example.com")
}
```

```go
import "net/http"

func cors(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin"))
	w.Header().Set("Access-Control-Allow-Credentials", "true")
}
```

## ✅ Good

```go
import (
	"net/http"
	"slices"
)

func cors(w http.ResponseWriter, r *http.Request, allowed []string) {
	origin := r.Header.Get("Origin")
	if !slices.Contains(allowed, origin) {
		return
	}

	w.Header().Set("Access-Control-Allow-Origin", origin)
	w.Header().Set("Access-Control-Allow-Credentials", "true")
	w.Header().Add("Vary", "Origin")
}
```

```go
import (
	"net/url"
	"strings"
)

func isOurs(u *url.URL) bool {
	host := u.Hostname()

	return host == "example.com" || strings.HasSuffix(host, ".example.com")
}
```

## Details

**A part of a name.** `strings.HasSuffix`, `HasPrefix` and `Contains` on an origin, and `HasSuffix` on a host, with a text that leaves room for another site, `localhost` included: `http://localhost.evil.example` starts with `http://localhost`. `.example.com` with its dot passes at the end of a parsed host. `https://` alone passes, and so does a prefix that goes on after the host (`https://example.com/`, `http://localhost:`). A referer is a whole address, so only `HasPrefix` is asked of it.

**An answer for everyone.** `Access-Control-Allow-Origin` set to the request's own `Origin`, together with `Access-Control-Allow-Credentials`, on lines that run without a check of the origin. A check holds it against something of yours: a list, a map, a fixed value, or a function such as `isAllowed(origin)`. The same as options of a CORS package: `AllowCredentials: true` with an `AllowOriginFunc` that only says `true`. Without credentials it passes. One round of a loop that sets the origin, and another that sets the credentials on the same answer, is reported too.
