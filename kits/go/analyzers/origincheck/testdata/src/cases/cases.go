// Package cases holds forms that a first version of the rule missed, or reported though they are right.
package cases

import (
	"log"
	"net/http"
	"net/url"
	"slices"
	"strings"

	"github.com/gin-gonic/gin"
)

func suffix(r *http.Request) bool { return strings.HasSuffix(r.Header.Get("Origin"), "example.com") } // want `strings\.HasSuffix\(…, "example\.com"\) also accep`

func suffixGinDirect(c *gin.Context) bool {
	return strings.HasSuffix(c.GetHeader("Origin"), "example.com") // want `strings\.HasSuffix\(…, "example\.com"\) also accep`
}

func suffixGinVar(c *gin.Context) bool {
	origin := c.GetHeader("Origin")
	return strings.HasSuffix(origin, "example.com") // want `strings\.HasSuffix\(…, "example\.com"\) also accep`
}

func containsLocalhost(r *http.Request) bool {
	return strings.Contains(r.Header.Get("Origin"), "localhost") // want `strings\.Contains\(…, "localhost"\) also accepts `
}

func prefixLocalhost(r *http.Request) bool {
	return strings.HasPrefix(r.Header.Get("Origin"), "http://localhost") // want `strings\.HasPrefix\(…, "http://localhost"\) also `
}

func prefixLocalhostColon(r *http.Request) bool {
	return strings.HasPrefix(r.Header.Get("Origin"), "http://localhost:")
}

func listLoop(r *http.Request) bool {
	origin := r.Header.Get("Origin")
	for _, d := range []string{"example.com", "example.org"} {
		if strings.HasSuffix(origin, d) { // want `strings\.HasSuffix\(…, "example\.com"\) also accep`
			return true
		}
	}
	return false
}

func originURLHost(r *http.Request) bool {
	originURL := r.Header.Get("Origin")
	return strings.HasPrefix(originURL, "https://example.com") // want `strings\.HasPrefix\(…, "https://example\.com"\) al`
}

func reflect(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin")) // want `every site may read this answer with the visit`
	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

func reflectNullCheck(w http.ResponseWriter, r *http.Request) {
	origin := r.Header.Get("Origin")
	if origin == "null" {
		return
	}
	w.Header().Set("Access-Control-Allow-Origin", origin) // want `every site may read this answer with the visit`
	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

func reflectPrefixHttps(w http.ResponseWriter, r *http.Request) {
	origin := r.Header.Get("Origin")
	if !strings.HasPrefix(origin, "https://") {
		return
	}
	w.Header().Set("Access-Control-Allow-Origin", origin) // want `every site may read this answer with the visit`
	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

func reflectUnreadCheck(w http.ResponseWriter, r *http.Request, allowed []string) {
	origin := r.Header.Get("Origin")
	if !slices.Contains(allowed, origin) {
		log.Printf("unknown origin %q", origin)
	}
	w.Header().Set("Access-Control-Allow-Origin", origin) // want `every site may read this answer with the visit`
	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

func ginCHeader(c *gin.Context) {
	c.Header("Access-Control-Allow-Origin", c.GetHeader("Origin")) // want `every site may read this answer with the visit`
	c.Header("Access-Control-Allow-Credentials", "true")
}

func ginWriter(c *gin.Context) {
	c.Writer.Header().Set("Access-Control-Allow-Origin", c.Request.Header.Get("Origin")) // want `every site may read this answer with the visit`
	c.Writer.Header().Set("Access-Control-Allow-Credentials", "true")
}

func ginWriterGetheader(c *gin.Context) {
	origin := c.GetHeader("Origin")
	c.Writer.Header().Set("Access-Control-Allow-Origin", origin) // want `every site may read this answer with the visit`
	c.Writer.Header().Set("Access-Control-Allow-Credentials", "true")
}

type corsConfig struct {
	AllowCredentials bool
	AllowOriginFunc  func(string) bool
}

func optionsLiteral() corsConfig {
	return corsConfig{AllowCredentials: true, AllowOriginFunc: func(string) bool { return true }} // want `every site may read this answer with the visit`
}

func optionsAssigned() corsConfig {
	var c corsConfig
	c.AllowCredentials = true
	c.AllowOriginFunc = func(string) bool { return true } // want `every site may read this answer with the visit`
	return c
}

func optionsNamedFunc() corsConfig {
	return corsConfig{AllowCredentials: true, AllowOriginFunc: allowAll} // want `every site may read this answer with the visit`
}

func allowAll(string) bool { return true }

func slicesIndex(w http.ResponseWriter, r *http.Request, allowed []string) {
	origin := r.Header.Get("Origin")
	if slices.Index(allowed, origin) < 0 {
		return
	}
	w.Header().Set("Access-Control-Allow-Origin", origin)
	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

type tenants struct{}

func (tenants) ByOrigin(string) (string, error) { return "", nil }

func lookupErr(w http.ResponseWriter, r *http.Request, t tenants) {
	origin := r.Header.Get("Origin")
	if _, err := t.ByOrigin(origin); err != nil {
		return
	}
	w.Header().Set("Access-Control-Allow-Origin", origin)
	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

func refererStats(r *http.Request) string {
	referer := r.Referer()
	if strings.Contains(referer, "google.com") {
		return "search"
	}
	return "other"
}

func hostExactOrDot(u *url.URL) bool {
	return u.Hostname() == "example.com" || strings.HasSuffix(u.Hostname(), ".example.com")
}

func forge(u *url.URL) string {
	switch {
	case strings.HasSuffix(u.Host, "github.com"):
		return "github icon"
	}
	return ""
}

func rangeExact(w http.ResponseWriter, r *http.Request, allowed []string) {
	origin := r.Header.Get("Origin")
	for _, a := range allowed {
		if a == origin {
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Credentials", "true")
		}
	}
}

// Every site may read what it can without the cookie.
func cookiesForOurs(w http.ResponseWriter, r *http.Request, allowed []string) {
	origin := r.Header.Get("Origin")
	w.Header().Set("Access-Control-Allow-Origin", origin)
	if slices.Contains(allowed, origin) {
		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

func cookiesForMost(w http.ResponseWriter, r *http.Request) {
	origin := r.Header.Get("Origin")
	w.Header().Set("Access-Control-Allow-Origin", origin) // want `every site may read this answer`
	if origin != "null" {
		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}
