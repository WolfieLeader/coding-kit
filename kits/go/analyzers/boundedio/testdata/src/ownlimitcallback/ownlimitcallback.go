// Package ownlimitcallback limits a body before a function that it gets, and that is no handler.
package ownlimitcallback

import (
	"encoding/json"
	"io"
	"net/http"
)

func withBody(w http.ResponseWriter, r *http.Request, decode func(*http.Request) error) error {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)

	return decode(r)
}

func withResult(w http.ResponseWriter, r *http.Request, answer func(http.ResponseWriter, *http.Request) error) error {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)

	return answer(w, r)
}

func withName(w http.ResponseWriter, r *http.Request, save func(string, *http.Request), log func(http.ResponseWriter, string, *http.Request)) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	save("name", r)
	log(w, "name", r)
}

func upload(w http.ResponseWriter, r *http.Request) {
	_ = withBody(w, r, func(r *http.Request) error {
		return json.NewDecoder(r.Body).Decode(&struct{}{}) // want `unbounded read of http.Request.Body`
	})
}

func open(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}
