// Package ownlimitcopy has a middleware that limits a copy, and hands that on.
package ownlimitcopy

import (
	"io"
	"net/http"
)

func limit(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		in := r.Clone(r.Context())
		in.Body = http.MaxBytesReader(w, in.Body, 1<<20)
		next.ServeHTTP(w, in)
	})
}

func upload(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body)
}
