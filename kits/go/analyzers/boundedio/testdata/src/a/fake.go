package a

import (
	"io"
	"net/http"
	"testing"
)

// A stand-in server that only tests start.
func fakeServer(t *testing.T) http.HandlerFunc {
	return func(_ http.ResponseWriter, r *http.Request) {
		if _, err := io.ReadAll(r.Body); err != nil {
			t.Error(err)
		}
	}
}
