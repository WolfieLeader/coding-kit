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

// The program picked the host that answers.
func goodResponse(resp *http.Response) {
	_, _ = io.ReadAll(resp.Body)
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

func goodInline(r *http.Request, gz *gzip.Reader) {
	_, _ = io.ReadAll(io.LimitReader(r.Body, 1<<20))
	_, _ = io.ReadAll(io.LimitReader(gz, 1<<20))

	var buf bytes.Buffer
	_, _ = io.CopyN(&buf, gz, 1<<20)
	_, _ = io.Copy(io.Discard, r.Body)
}

const maxBody = 1 << 20

// goodReadAtMost is the fix the message gives for a gzip stream.
func goodReadAtMost(gz *gzip.Reader) ([]byte, error) {
	plain, err := io.ReadAll(io.LimitReader(gz, maxBody+1))
	if err != nil {
		return nil, err
	}

	if len(plain) > maxBody {
		return nil, errors.New("decompressed body over 1 MiB")
	}

	return plain, nil
}
