package clean

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestPing(t *testing.T) {
	t.Parallel()

	srv := server(t, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))

	ok, err := Ping(t.Context(), srv.Client(), srv.URL)
	if err != nil {
		t.Fatalf("Ping: %v", err)
	}

	if !ok {
		t.Fatal("Ping reported the server as down")
	}
}

// server starts a test server, or stops the test. The compiler asks for the return after t.Fatal.
func server(t *testing.T, handler http.Handler) *httptest.Server {
	t.Helper()

	if handler == nil {
		t.Fatal("no handler")

		return nil
	}

	srv := httptest.NewServer(handler)
	t.Cleanup(srv.Close)

	return srv
}

// unreadable is a fake body. A fake that is called when it must not be stops the test with a panic.
type unreadable struct{}

func (unreadable) Read([]byte) (int, error) { panic("the body was read") }

func (unreadable) Close() error { return nil }

func TestDiscardDoesNotRead(t *testing.T) {
	t.Parallel()

	Discard(unreadable{})
}
