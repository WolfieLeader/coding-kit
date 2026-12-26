// Package ownlimithelper limits a body before a helper reads it. Every other handler is on its own.
package ownlimithelper

import (
	"bytes"
	"io"
	"net/http"
)

func upload(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	_, _ = read(r)
}

func read(r *http.Request) ([]byte, error) { return io.ReadAll(r.Body) }

type server struct{ other http.Handler }

func (s *server) delegate(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	s.other.ServeHTTP(w, r)
}

func dispatchInternal(w http.ResponseWriter, r *http.Request, handler http.HandlerFunc, body []byte) {
	internal := r.Clone(r.Context())
	internal.Body = io.NopCloser(bytes.NewReader(body))
	handler(w, internal)
}

func readFirst(next http.Handler) http.HandlerFunc {
	return func(_ http.ResponseWriter, r *http.Request) {
		_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
	}
}
