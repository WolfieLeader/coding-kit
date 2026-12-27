// Package ownlimitfuncs sets the limit in a middleware that gets the next handler as an http.HandlerFunc.
package ownlimitfuncs

import (
	"io"
	"net/http"
)

func limit(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		next(w, r)
	}
}

func upload(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body)
}
