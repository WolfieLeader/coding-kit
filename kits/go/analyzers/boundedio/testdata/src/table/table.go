// Package table limits a function that picks the handler from a map.
package table

import (
	"io"
	"net/http"
)

var routes = map[string]http.HandlerFunc{"/upload": upload}

func handler() http.Handler {
	return http.MaxBytesHandler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		routes[r.URL.Path](w, r)
	}), 1<<20)
}

func upload(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body)
}
