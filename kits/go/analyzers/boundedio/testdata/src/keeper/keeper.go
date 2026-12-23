// Package keeper limits a handler that keeps its request in a struct, and no other handler.
package keeper

import (
	"io"
	"log"
	"net/http"
)

type exchange struct{ request *http.Request }

func (e *exchange) read() ([]byte, error) {
	r := e.request

	return io.ReadAll(r.Body)
}

func readInner(e exchange) ([]byte, error) {
	r := e.request

	return io.ReadAll(r.Body)
}

type entry struct{ request *http.Request }

func upload(_ http.ResponseWriter, r *http.Request) {
	log.Print(entry{r})
	_, _ = (&exchange{request: r}).read()
	_, _ = readInner(exchange{r})
}

func handler() http.Handler {
	mux := http.NewServeMux()
	mux.Handle("POST /upload", http.MaxBytesHandler(http.HandlerFunc(upload), 1<<20))
	mux.HandleFunc("POST /open", open)

	return mux
}

func open(_ http.ResponseWriter, r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}
