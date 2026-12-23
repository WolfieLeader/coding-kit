// Package limiter calls http.MaxBytesHandler by another name.
package limiter

import (
	"io"
	"net/http"
)

var limit = http.MaxBytesHandler

func upload(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body)
}

func handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /upload", upload)

	return limit(mux, 1<<20)
}
