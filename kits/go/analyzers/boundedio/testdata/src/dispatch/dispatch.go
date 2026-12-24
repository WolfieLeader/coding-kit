// Package dispatch limits a handler that finds the next one behind an interface.
package dispatch

import (
	"io"
	"net/http"
)

type endpoint interface {
	handle(w http.ResponseWriter, r *http.Request)
}

type server struct{ endpoints map[string]endpoint }

func (s *server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.endpoints[r.URL.Path].handle(w, r)
}

type upload struct{}

func (upload) handle(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body)
}

func handler() http.Handler {
	return http.MaxBytesHandler(&server{map[string]endpoint{"/upload": upload{}}}, 1<<20)
}
