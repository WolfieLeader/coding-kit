// Package middleware limits whatever handler comes next.
package middleware

import (
	"io"
	"net/http"
)

func limit(next http.Handler) http.Handler {
	return http.MaxBytesHandler(next, 1<<20)
}

func upload(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body)
}
