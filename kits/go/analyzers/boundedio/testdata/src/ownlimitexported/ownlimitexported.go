// Package ownlimitexported limits a body before helpers that another package can call too, without a limit.
package ownlimitexported

import (
	"io"
	"net/http"
)

type Store struct{}

func upload(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	_, _ = ReadJSON(r)
	Store{}.Save(r)
	read(r)
}

func ReadJSON(r *http.Request) ([]byte, error) {
	inner(r)

	return io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

func (Store) Save(r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

// Its one caller is exported.
func inner(r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

func read(r *http.Request) { _, _ = io.ReadAll(r.Body) }
