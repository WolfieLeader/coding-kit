// Package limited puts every handler behind one limit.
package limited

import (
	"io"
	"net/http"
)

func handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /uploads", upload)

	return http.MaxBytesHandler(mux, 1<<20)
}

func upload(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body)
}
