package a

import (
	"errors"
	"fmt"
	"log/slog"
	"net/http"
)

type codeErr struct{ code int }

func (e *codeErr) Error() string { return fmt.Sprintf("code %d", e.code) }

func pick() int { return http.StatusTeapot }

func handler(w http.ResponseWriter, r *http.Request) {
	err := errors.New("pq: password authentication failed for user app")

	http.Error(w, err.Error(), http.StatusInternalServerError)                  // want `http.Error sends the error's text to the client`
	http.Error(w, "save failed: "+err.Error(), 500)                             // want `http.Error sends the error's text to the client`
	http.Error(w, fmt.Sprintf("save failed: %v", err), http.StatusBadGateway)   // want `http.Error sends the error's text to the client`
	http.Error(w, fmt.Sprint(&codeErr{code: 7}), http.StatusServiceUnavailable) // want `http.Error sends the error's text to the client`

	// Logged, with a generic message for the client.
	slog.ErrorContext(r.Context(), "save failed", "err", err)
	http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)

	// A 4xx names the caller's own mistake, and a status known only at run time is not judged.
	http.Error(w, err.Error(), http.StatusBadRequest)
	http.Error(w, err.Error(), pick())

	// Text that holds no error.
	http.Error(w, fmt.Sprintf("%d items", 3), http.StatusInternalServerError)
}
