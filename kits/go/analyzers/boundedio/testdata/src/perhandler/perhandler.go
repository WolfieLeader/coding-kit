// Package perhandler limits some of its handlers, one by one.
package perhandler

import (
	"io"
	"net/http"
)

type avatar struct{}

func (avatar) ServeHTTP(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body)
}

type export struct{}

func (*export) ServeHTTP(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

func handler() http.Handler {
	mux := http.NewServeMux()
	mux.Handle("POST /small", http.MaxBytesHandler(http.HandlerFunc(small), 1024))
	mux.Handle("POST /avatar", http.MaxBytesHandler(avatar{}, 1024))
	mux.Handle("POST /export", &export{})
	mux.HandleFunc("POST /upload", upload)
	mux.Handle("POST /inline", http.MaxBytesHandler(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		_, _ = io.ReadAll(r.Body)
	}), 1024))
	mux.HandleFunc("POST /open", func(_ http.ResponseWriter, r *http.Request) {
		_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
	})

	return mux
}

func small(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body)
}

func upload(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

// The limited function hands the request on to the functions it calls.
func routes() http.Handler { return http.MaxBytesHandler(http.HandlerFunc(route), 1024) }

func route(w http.ResponseWriter, r *http.Request) {
	if r.URL.Path == "/called" {
		called(w, r)
	}
}

func called(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body)
}

// sessions is what another package offers: it reads the request, and runs no handler.
type sessions interface {
	Get(r *http.Request, name string) (string, error)
}

func profile(store sessions) http.Handler {
	return http.MaxBytesHandler(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		_, _ = store.Get(r, "session")
		_, _ = io.ReadAll(r.Body)
	}), 1024)
}
