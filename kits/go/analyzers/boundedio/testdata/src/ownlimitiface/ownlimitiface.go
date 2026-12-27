// Package ownlimitiface limits a body before a helper that hands it to one handler. The server calls the others itself.
package ownlimitiface

import (
	"io"
	"net/http"
)

type server struct{ other http.Handler }

func (s *server) limited(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	s.forward(w, r)
}

func (s *server) forward(w http.ResponseWriter, r *http.Request) { s.other.ServeHTTP(w, r) }

type upload struct{}

func (upload) ServeHTTP(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}
