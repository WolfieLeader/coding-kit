// Package elsewhere has limits, and handlers that no registration in sight puts behind one of them.
package elsewhere

import (
	"encoding/json"
	"io"
	"net/http"
)

func limit(next http.Handler) http.Handler { return http.MaxBytesHandler(next, 1<<20) }

func upload(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

// What a mux from elsewhere runs says nothing of upload.
func serve(mux *http.ServeMux) http.Handler { return limit(mux) }

// A helper reads what its callers give it, and the next caller can forget the limit.
func save(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	_, _ = read(r)
}

func read(r *http.Request) ([]byte, error) {
	return io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

// A handler in a map can run behind any server.
var byPath = map[string]http.HandlerFunc{"/picked": picked}

func handler() http.Handler {
	return http.MaxBytesHandler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { byPath[r.URL.Path](w, r) }), 1<<20)
}

func picked(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

// A callback that is no handler.
func withBody(w http.ResponseWriter, r *http.Request, decode func(*http.Request) error) error {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)

	return decode(r)
}

func decoded(w http.ResponseWriter, r *http.Request) {
	_ = json.NewDecoder(r.Body).Decode(&struct{}{}) // want `unbounded read of http.Request.Body`
	_ = withBody(w, r, func(*http.Request) error { return nil })
}
