package routes_test

import (
	"errors"
	"io"
	"net/http"
	"testing"

	"github.com/WolfieLeader/coding-kit/kits/go/templates/routes"
)

// public is every route that answers a caller with no session, and why it may.
// The pull request that adds one says who calls it, and a person reviews it.
var public = map[string]string{
	"GET /healthz": "the load balancer has no session",
	"GET /readyz":  "the load balancer has no session",
}

// newHandler stands for the service's own constructor, the one main calls. It
// returns the handler with everything around it, and the patterns of its Mux.
func newHandler() (http.Handler, []string) {
	mux := routes.NewMux()
	mux.HandleFunc("GET /healthz", noContent)
	mux.HandleFunc("GET /readyz", noContent)
	mux.Handle("GET /orders/{id}", signedIn(http.NotFoundHandler()))
	mux.Handle("POST /orders", signedIn(http.HandlerFunc(readBody)))

	return http.NewCrossOriginProtection().Handler(http.MaxBytesHandler(mux, 1<<20)), mux.Patterns()
}

// signIn puts a session on the request. The walk calls it before each request
// that needs one, because the request before may have signed out. Where the
// service takes a cookie and a bearer token, use the cookie: a browser adds
// that one for another site too.
func signIn(r *http.Request) { r.AddCookie(&http.Cookie{Name: "session", Value: "test"}) }

// TestRoutesRefuseStrangers is the test a service copies.
func TestRoutesRefuseStrangers(t *testing.T) {
	t.Parallel()

	handler, patterns := newHandler()
	for _, problem := range walk(t, handler, patterns, signIn, public) {
		t.Error(problem)
	}
}

func signedIn(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if c, err := r.Cookie("session"); err != nil || c.Value != "test" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}

		next.ServeHTTP(w, r)
	})
}

func noContent(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) }

func readBody(w http.ResponseWriter, r *http.Request) {
	if _, err := io.ReadAll(r.Body); err != nil {
		if _, ok := errors.AsType[*http.MaxBytesError](err); ok {
			w.WriteHeader(http.StatusRequestEntityTooLarge)
			return
		}

		w.WriteHeader(http.StatusBadRequest)

		return
	}

	w.WriteHeader(http.StatusNoContent)
}
