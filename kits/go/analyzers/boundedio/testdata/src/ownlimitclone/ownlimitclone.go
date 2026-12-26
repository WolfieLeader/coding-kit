// Package ownlimitclone limits a copy of the request, and not the request.
package ownlimitclone

import (
	"io"
	"net/http"
)

// One part of a batch gets a limit. That says nothing of the requests that come from the server.
func batch(w http.ResponseWriter, r *http.Request, h http.HandlerFunc) {
	in := r.Clone(r.Context())
	in.Body = http.MaxBytesReader(w, in.Body, 1<<20)
	h(w, in)
	decode(r)
	parse(in.WithContext(r.Context()))
}

// The middleware hands on the request itself, and the limit is on another.
func copied(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		in := r.Clone(r.Context())
		in.Body = http.MaxBytesReader(w, in.Body, 1<<20)
		parse(in)
		next.ServeHTTP(w, r)
	})
}

func decode(r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

func parse(r *http.Request) { _, _ = io.ReadAll(r.Body) }

func upload(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}
