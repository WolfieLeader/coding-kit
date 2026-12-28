package a

import (
	"fmt"
	"net/http"
)

func otherVary(w http.ResponseWriter, r *http.Request) {
	_, _ = r.Cookie("session")
	w.Header().Set("Vary", "Accept-Encoding")
	w.Header().Set("Cache-Control", "public, max-age=300") // want `this answer is made from what one visitor sent`
}

func counted(w http.ResponseWriter, r *http.Request, ttl int) {
	_, _ = r.Cookie("session")
	w.Header().Set("Cache-Control", fmt.Sprintf("public, max-age=%d", ttl)) // want `this answer is made from what one visitor sent`
}

func forCDN(w http.ResponseWriter, r *http.Request) {
	_, _ = r.Cookie("session")
	w.Header().Set("CDN-Cache-Control", "s-maxage=60")       // want `this answer is made from what one visitor sent`
	w.Header().Set("Surrogate-Control", "public")            // want `this answer is made from what one visitor sent`
	w.Header().Set("Cloudflare-CDN-Cache-Control", "public") // want `this answer is made from what one visitor sent`
}

func notForCDN(w http.ResponseWriter, r *http.Request) {
	_, _ = r.Cookie("session")
	w.Header().Set("CDN-Cache-Control", "s-maxage=0")
	w.Header().Set("Surrogate-Control", "private, s-maxage=60")
}

func variesByAll(w http.ResponseWriter, r *http.Request, names string) {
	_, _ = r.Cookie("session")
	w.Header().Add("Vary", names)
	w.Header().Set("Cache-Control", "public, max-age=300")
}

func strangerBySession(w http.ResponseWriter, r *http.Request) {
	session := r.Header.Get("Authorization")
	if session == "" {
		w.Header().Set("Cache-Control", "public, max-age=300")
	}
}

func strangerByLogin(w http.ResponseWriter, r *http.Request) {
	user, _, ok := r.BasicAuth()
	if !ok {
		w.Header().Set("Cache-Control", "public, max-age=300")
		return
	}

	w.Header().Set("X-User", user)
}

func longSession(w http.ResponseWriter, r *http.Request) {
	session := r.Header.Get("Authorization")
	if len(session) > 10 {
		w.Header().Set("Cache-Control", "public, max-age=300") // want `this answer is made from what one visitor sent`
	}
}

func otherText(w http.ResponseWriter, r *http.Request, page string) {
	_, _ = r.Cookie("session")
	if page == "" {
		w.Header().Set("Cache-Control", "public, max-age=300") // want `this answer is made from what one visitor sent`
	}
}

func title() string { return "" }

func ownText(w http.ResponseWriter, r *http.Request) {
	_, _ = r.Cookie("session")
	page := title()
	if page == "" {
		w.Header().Set("Cache-Control", "public, max-age=300") // want `this answer is made from what one visitor sent`
	}
}
