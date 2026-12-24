// Package server limits a handler of its own that passes requests on.
package server

import (
	"io"
	"net/http"
)

type server struct{ mux *http.ServeMux }

func (s *server) ServeHTTP(w http.ResponseWriter, r *http.Request) { s.mux.ServeHTTP(w, r) }

func handler() http.Handler {
	s := &server{http.NewServeMux()}
	s.mux.HandleFunc("POST /upload", s.upload)

	return http.MaxBytesHandler(s, 1<<20)
}

func (s *server) upload(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body)
}
