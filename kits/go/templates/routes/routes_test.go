package routes_test

import (
	"net/http"
	"slices"
	"testing"

	"github.com/WolfieLeader/coding-kit/kits/go/templates/routes"
)

// reviewed is every route the service serves. A change here is a change to
// what the service exposes: the pull request that makes it says why, and a
// person reviews it.
var reviewed = []string{
	"GET /health",
	"POST /orders",
}

// newHandler stands for the service's own constructor, the one main calls.
func newHandler() *routes.Mux {
	mux := routes.NewMux()
	ok := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) })

	mux.Handle("GET /health", ok)
	mux.Handle("POST /orders", ok)

	return mux
}

// TestRoutesAreReviewed is the test a service copies.
func TestRoutesAreReviewed(t *testing.T) {
	t.Parallel()

	added, removed := routes.Unreviewed(newHandler().Patterns(), reviewed)
	for _, p := range added {
		t.Errorf("%s is served and not reviewed: add it to reviewed, and say in the pull request who may call it", p)
	}

	for _, p := range removed {
		t.Errorf("%s is reviewed and no longer served: remove it from reviewed", p)
	}
}

// TestUnreviewedFindsTheDifference proves that the copied test fails for a
// route added without review, and for a reviewed route that went away.
func TestUnreviewedFindsTheDifference(t *testing.T) {
	t.Parallel()

	mux := newHandler()
	mux.Handle("DELETE /orders/{id}", http.NotFoundHandler())
	mux.HandleFunc("GET /internal/debug", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	})

	added, removed := routes.Unreviewed(mux.Patterns(), append(slices.Clone(reviewed), "GET /metrics"))
	if !slices.Equal(added, []string{"DELETE /orders/{id}", "GET /internal/debug"}) || !slices.Equal(removed, []string{"GET /metrics"}) {
		t.Errorf("added %q, removed %q", added, removed)
	}
}
