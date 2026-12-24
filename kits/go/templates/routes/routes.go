// Package routes is the kit's template for a service's reviewed routes: a
// test fails when the routes the service serves differ from a list that a
// person reviewed, so a route an agent adds is never public unseen.
//
// Copy this file into the package that builds the service's handler, and
// register every route through Mux. Copy routes_test.go beside it, build the
// handler the way main does, and list the routes in reviewed.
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

// Unreviewed returns the patterns served and not reviewed, and those reviewed
// and no longer served.
func Unreviewed(served, reviewed []string) (added, removed []string) {
	for _, p := range served {
		if !slices.Contains(reviewed, p) {
			added = append(added, p)
		}
	}

	for _, p := range reviewed {
		if !slices.Contains(served, p) {
			removed = append(removed, p)
		}
	}

	return added, removed
}
