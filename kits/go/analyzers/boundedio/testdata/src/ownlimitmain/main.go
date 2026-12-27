package main

import (
	"io"
	"net/http"
)

func upload(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	_, _ = ReadJSON(r)
}

func ReadJSON(r *http.Request) ([]byte, error) {
	return io.ReadAll(r.Body)
}
