// Package ownlimitfunc sets the limit in a middleware that gets the next handler as a plain function.
package ownlimitfunc

import (
	"io"
	"net/http"
)

func limit(w http.ResponseWriter, r *http.Request, next func(http.ResponseWriter, *http.Request)) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	next(w, r)
}

func upload(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body)
}
