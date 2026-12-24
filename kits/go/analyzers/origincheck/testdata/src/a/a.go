package a

import (
	"net/http"
	"net/url"
	"slices"
	"strings"
)

func parts(r *http.Request, u *url.URL, origin string) {
	_ = strings.HasSuffix(origin, "example.com")                         // want `strings\.HasSuffix\(…, "example\.com"\) also accepts a site that someone else can register, such as evil-example\.com`
	_ = strings.HasPrefix(r.Header.Get("Origin"), "https://example.com") // want `such as https://example\.com\.evil\.example`
	_ = strings.HasPrefix(r.Referer(), "https://example.com")            // want `strings\.HasPrefix`
	_ = strings.HasSuffix(u.Hostname(), "example.com")                   // want `strings\.HasSuffix`
	_ = strings.HasSuffix(r.Host, "example.com")                         // want `strings\.HasSuffix`
	_ = strings.HasSuffix(strings.ToLower(u.Host), "example.com")        // want `strings\.HasSuffix`

	from := r.Header.Get("Origin")
	_ = strings.HasSuffix(from, "example.com") // want `strings\.HasSuffix`
}

func whole(r *http.Request, u *url.URL, origin, path string) {
	_ = strings.HasSuffix(u.Hostname(), ".example.com")
	_ = strings.Contains(u.Host, "youtube.com")
	_ = strings.HasPrefix(origin, "https://")
	_ = strings.HasPrefix(origin, "https://example.com/")
	_ = strings.HasPrefix(origin, "http://localhost:")
	_ = strings.HasSuffix(path, "example.com")
	_ = origin == "https://example.com"
}

func open(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin")) // want `every site may read this answer with the visitor's cookie`
	w.Header().Set("Access-Control-Allow-Credentials", "true")
}

func openWhenSent(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	if origin := r.Header.Get("Origin"); origin != "" {
		h.Set("access-control-allow-origin", origin) // want `every site may read this answer`
		h.Set("Access-Control-Allow-Credentials", "true")
	}
}

func listed(w http.ResponseWriter, r *http.Request, allowed []string) {
	origin := r.Header.Get("Origin")
	if slices.Contains(allowed, origin) {
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Access-Control-Allow-Credentials", "true")
	}
}

func withoutCookies(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Access-Control-Allow-Origin", r.Header.Get("Origin"))
}

func fixed(w http.ResponseWriter, site string) {
	w.Header().Set("Access-Control-Allow-Origin", site)
	w.Header().Set("Access-Control-Allow-Credentials", "true")
}
