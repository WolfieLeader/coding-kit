// Package ownlimitcalls limits a body before a helper that calls what has no declaration here.
package ownlimitcalls

import (
	"io"
	"net/http"
)

var (
	onRequest = func(*http.Request) {}
	seen      []*http.Request
)

func upload(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	read(r)
}

func read(r *http.Request) {
	onRequest(r)
	seen = append(seen, r)
	_, _ = io.ReadAll(r.Body)
}
