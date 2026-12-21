package a

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"errors"
	"io"
	"net/http"
)

func badRequest(r *http.Request) {
	_, _ = io.ReadAll(r.Body) // want `unbounded read of http.Request.Body; wrap it with http.MaxBytesReader, which fails with \*http.MaxBytesError past the limit$`

	var v any
	_ = json.NewDecoder(r.Body).Decode(&v) // want `unbounded read of http.Request.Body; wrap it with http.MaxBytesReader`
}

func badResponse(resp *http.Response) {
	_, _ = io.ReadAll(resp.Body) // want `unbounded io.ReadAll on http.Response.Body; read at most n\+1 bytes \(io.LimitReader\(r, n\+1\)\) and return an error when more than n arrive$`
}

func badGzip(gz *gzip.Reader) {
	_, _ = io.ReadAll(gz) // want `decompression bombs; read at most n\+1 bytes .* and return an error when more than n arrive$`

	var buf bytes.Buffer
	_, _ = io.Copy(&buf, gz) // want `decompression bombs; read at most n\+1 bytes`
}

func goodRequest(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	_, _ = io.ReadAll(r.Body)

	var v any
	_ = json.NewDecoder(r.Body).Decode(&v)
}

func goodInline(r *http.Request, resp *http.Response, gz *gzip.Reader) {
	_, _ = io.ReadAll(io.LimitReader(r.Body, 1<<20))
	_, _ = io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	_, _ = io.ReadAll(io.LimitReader(gz, 1<<20))

	var buf bytes.Buffer
	_, _ = io.CopyN(&buf, gz, 1<<20)
	_, _ = io.Copy(io.Discard, resp.Body)
}

const maxBody = 1 << 20

// goodReadAtMost is the fix the messages give for a response or a gzip stream.
func goodReadAtMost(resp *http.Response, gz *gzip.Reader) ([]byte, error) {
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxBody+1))
	if err != nil {
		return nil, err
	}

	if len(body) > maxBody {
		return nil, errors.New("response body over 1 MiB")
	}

	plain, err := io.ReadAll(io.LimitReader(gz, maxBody+1))
	if err != nil {
		return nil, err
	}

	if len(plain) > maxBody {
		return nil, errors.New("decompressed body over 1 MiB")
	}

	return append(body, plain...), nil
}
