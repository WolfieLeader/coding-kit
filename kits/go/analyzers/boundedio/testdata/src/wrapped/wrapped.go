// Package wrapped gives a limiting middleware to some of its handlers.
package wrapped

import (
	"io"
	"net/http"
)

func limit(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		next.ServeHTTP(w, r)
	})
}

func limitTo(n int64) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.MaxBytesHandler(next, n)
	}
}

func limitFunc(w http.ResponseWriter, r *http.Request, next http.HandlerFunc) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	next(w, r)
}

func handler() http.Handler {
	mux := http.NewServeMux()
	mux.Handle("POST /upload", limit(http.HandlerFunc(upload)))
	mux.Handle("POST /avatar", limitTo(1024)(http.HandlerFunc(avatar)))
	mux.HandleFunc("POST /note", func(w http.ResponseWriter, r *http.Request) { limitFunc(w, r, note) })
	mux.HandleFunc("POST /open", open)

	return mux
}

func upload(_ http.ResponseWriter, r *http.Request) { _, _ = io.ReadAll(r.Body) }

func avatar(_ http.ResponseWriter, r *http.Request) { _, _ = io.ReadAll(r.Body) }

func note(_ http.ResponseWriter, r *http.Request) { _, _ = io.ReadAll(r.Body) }

func open(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}
