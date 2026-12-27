// Package ownlimitshared has helpers that a handler with a limit shares with one that has none.
package ownlimitshared

import (
	"io"
	"net/http"
)

func limited(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	decode(r)
	first(r)
	named(r)
}

func open(_ http.ResponseWriter, r *http.Request) {
	decode(r)
	early(r)
}

func decode(r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
	deeper(r)
}

// Its one caller is a helper that gets both.
func deeper(r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

// Every way to these two has the limit, also the one from itself.
func first(r *http.Request) { second(r, 2) }

func second(r *http.Request, left int) {
	if left > 0 {
		second(r, left-1)
	}

	_, _ = io.ReadAll(r.Body)
}

// The limit comes after the call.
func late(w http.ResponseWriter, r *http.Request) {
	early(r)
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	early(r)
}

func early(r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

// Whoever gets it as a value calls it with any request.
func named(r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

var byName = map[string]func(*http.Request){"named": named}

type store interface{ save(r *http.Request) }

type disk struct{}

func (disk) save(r *http.Request) { _, _ = io.ReadAll(r.Body) }

func keep(w http.ResponseWriter, r *http.Request, to store) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	to.save(r)
}

type loader interface{ load(r *http.Request) }

type memory struct{}

func (memory) load(r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

func fill(w http.ResponseWriter, r *http.Request, from loader) {
	from.load(r)
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	memory{}.load(r)
}
