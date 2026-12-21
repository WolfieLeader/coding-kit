package clean

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

// TestShutdown closes the server in Cleanup with a context of its own:
// t.Context is canceled before Cleanup runs, so the swap usetesting asked for
// fails the test. A request handed straight to a handler needs no context:
// noctx reported it.
func TestShutdown(t *testing.T) {
	t.Parallel()

	srv := &http.Server{Handler: http.NotFoundHandler()}
	t.Cleanup(func() { _ = srv.Shutdown(context.Background()) })

	rec := httptest.NewRecorder()
	srv.Handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/", http.NoBody))

	if got := rec.Result().StatusCode; got != http.StatusNotFound {
		t.Errorf("status %d, want %d", got, http.StatusNotFound)
	}
}
