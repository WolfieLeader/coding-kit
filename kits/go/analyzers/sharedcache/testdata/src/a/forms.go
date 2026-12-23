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

func variesByAll(w http.ResponseWriter, r *http.Request, names string) {
	_, _ = r.Cookie("session")
	w.Header().Add("Vary", names)
	w.Header().Set("Cache-Control", "public, max-age=300")
}
