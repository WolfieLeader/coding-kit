// Package routes is the kit's template for a service's routes: a test walks
// every one and knocks, so a route an agent adds fails until it refuses a
// caller with no session, or a person puts it on the public list.
//
// Copy this file into the package that builds the service's handler, and
// register every route through Mux. Copy walk_test.go beside it as it is, and
// routes_test.go, where you build the handler the way main does, sign in, and
// list the public routes.
package routes

import (
	"net/http"
	"slices"
)

// Mux is an http.ServeMux that remembers the pattern of every route it serves.
// http.ServeMux lists none of them, so the one inside stays private: a route
// it took directly would be served and not listed.
type Mux struct {
	mux      *http.ServeMux
	patterns []string
}

// NewMux returns a Mux that serves no route yet.
func NewMux() *Mux { return &Mux{mux: http.NewServeMux()} }

// Handle serves the pattern with the handler, as http.ServeMux.Handle does,
// and remembers the pattern.
func (m *Mux) Handle(pattern string, handler http.Handler) {
	m.mux.Handle(pattern, handler)
	m.patterns = append(m.patterns, pattern)
}

// HandleFunc serves the pattern with the handler function, as
// http.ServeMux.HandleFunc does, and remembers the pattern.
func (m *Mux) HandleFunc(pattern string, handler func(http.ResponseWriter, *http.Request)) {
	m.Handle(pattern, http.HandlerFunc(handler))
}

// ServeHTTP answers the request with the route that matches it.
func (m *Mux) ServeHTTP(w http.ResponseWriter, r *http.Request) { m.mux.ServeHTTP(w, r) }

// Patterns returns the patterns the Mux serves, sorted.
func (m *Mux) Patterns() []string { return slices.Sorted(slices.Values(m.patterns)) }
