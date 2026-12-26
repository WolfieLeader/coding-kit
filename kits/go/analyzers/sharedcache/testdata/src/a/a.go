package a

import (
	"net/http"
	"strings"
)

const forever = "public, max-age=31536000, immutable"

func me(w http.ResponseWriter, r *http.Request) {
	session, err := r.Cookie("session")
	if err != nil {
		w.WriteHeader(http.StatusUnauthorized)
		return
	}

	w.Header().Set("Cache-Control", "public, max-age=300") // want `this answer is made from what one visitor sent`
	w.Header().Set("X-User", session.Value)
}

func signedIn() http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		user, _, _ := r.BasicAuth()
		w.Header().Set("cache-control", "s-maxage=60") // want `this answer is made from what one visitor sent`
		w.Header().Set("X-User", user)
	}
}

func poisoned(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", forever) // want `this answer is made from what one visitor sent`
	w.Header().Set("Link", r.Header.Get("X-Forwarded-Host"))
}

func private(w http.ResponseWriter, r *http.Request) {
	_, _ = r.Cookie("session")
	w.Header().Set("Cache-Control", "private, no-store")
}

func varies(w http.ResponseWriter, r *http.Request) {
	_, _ = r.Cookie("session")
	w.Header().Set("Vary", "Cookie")
	w.Header().Set("Cache-Control", "public, max-age=300")
}

func oneBranch(w http.ResponseWriter, r *http.Request) {
	if _, err := r.Cookie("session"); err != nil {
		w.Header().Set("Cache-Control", "public, max-age=300")
		return
	}

	w.Header().Set("Cache-Control", "no-store")
}

func file(w http.ResponseWriter, r *http.Request) {
	if strings.HasSuffix(r.URL.Path, ".js") && r.Header.Get("If-None-Match") == "" {
		w.WriteHeader(http.StatusNotModified)
	}

	w.Header().Set("Cache-Control", forever)
}

func routes(mux *http.ServeMux) {
	mux.HandleFunc("GET /me", func(w http.ResponseWriter, r *http.Request) { _, _ = r.Cookie("session") })
	mux.HandleFunc("GET /logo", func(w http.ResponseWriter, _ *http.Request) { w.Header().Set("Cache-Control", forever) })
}

// A guest's cookie is a cookie too: the page can differ from one guest to the next.
func guest(w http.ResponseWriter, r *http.Request) {
	session := r.Header.Get("Authorization")
	if session == "guest" {
		w.Header().Set("Cache-Control", "public, max-age=300") // want `this answer is made from what one visitor sent`
	}
}

func nobody(w http.ResponseWriter, r *http.Request) {
	session := r.Header.Get("Authorization")
	if session == "" {
		w.Header().Set("Cache-Control", "public, max-age=300")
	}
}
