// Package keeper limits a handler that keeps its request in a struct.
package keeper

import (
	"io"
	"net/http"
)

type exchange struct{ request *http.Request }

func (e *exchange) read() ([]byte, error) {
	r := e.request

	return io.ReadAll(r.Body)
}

func upload(_ http.ResponseWriter, r *http.Request) {
	_, _ = (&exchange{request: r}).read()
}

func handler() http.Handler { return http.MaxBytesHandler(http.HandlerFunc(upload), 1<<20) }
