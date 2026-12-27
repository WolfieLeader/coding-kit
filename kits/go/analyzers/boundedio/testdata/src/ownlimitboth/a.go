// Package ownlimitboth limits one function in both ways: by hand first, and then with http.MaxBytesHandler.
package ownlimitboth

import (
	"io"
	"net/http"
)

var routes = map[string]http.HandlerFunc{"/upload": upload}

func byHand(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	route(w, r)
}

func route(w http.ResponseWriter, r *http.Request) { routes[r.URL.Path](w, r) }

func upload(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body)
}
