// Package ownlimitcontext hands on a copy of the limited request, with the same body.
package ownlimitcontext

import (
	"io"
	"net/http"
)

func limit(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		named := r.WithContext(r.Context())
		next.ServeHTTP(w, named)
	})
}

func upload(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body)
}
