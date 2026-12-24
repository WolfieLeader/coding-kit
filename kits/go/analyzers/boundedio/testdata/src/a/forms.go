package a

import (
	"compress/gzip"
	"encoding/json/jsontext"
	jsonv2 "encoding/json/v2"
	"io"
	"net/http"
)

func badV2(r *http.Request, gz *gzip.Reader) {
	var v any
	_ = jsonv2.UnmarshalRead(r.Body, &v) // want `unbounded read of http.Request.Body`
	_ = jsontext.NewDecoder(r.Body)      // want `unbounded read of http.Request.Body`
	_ = jsonv2.UnmarshalRead(gz, &v)     // want `decompression bombs`
}

func goodV2(w http.ResponseWriter, r *http.Request) {
	var v any
	_ = jsonv2.UnmarshalRead(http.MaxBytesReader(w, r.Body, 1<<20), &v)
}

func goodCloser(r *http.Request) {
	r.Body = io.NopCloser(io.LimitReader(r.Body, 1<<20))
	_, _ = io.ReadAll(r.Body)
}

func badCloser(r *http.Request) {
	r.Body = io.NopCloser(r.Body)
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

type held struct{ request *http.Request }

func badLimitOnAnother(w http.ResponseWriter, r *http.Request, h *held, readers []io.Reader) {
	h.request = r
	readers[0] = io.LimitReader(r.Body, 1<<20)
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body`
}

type upload struct{ req *http.Request }

func (u upload) read() ([]byte, error) { return io.ReadAll(u.req.Body) }
