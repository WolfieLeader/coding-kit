package a

import (
	"bufio"
	"bytes"
	"compress/flate"
	"compress/gzip"
	"compress/zlib"
	"io"
	"net/http"
	"os"
	"strings"

	"github.com/gin-gonic/gin"
)

func badGin(c *gin.Context) {
	_, _ = io.ReadAll(c.Request.Body) // want `unbounded read of http.Request.Body`
}

func goodGin(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 1<<20)
	_, _ = io.ReadAll(c.Request.Body)
}

// These readers hand on all that they get.
func badWrapped(r *http.Request, copied *bytes.Buffer) {
	_, _ = io.ReadAll(bufio.NewReader(r.Body))       // want `unbounded read of http.Request.Body`
	_, _ = io.ReadAll(io.TeeReader(r.Body, copied))  // want `unbounded read of http.Request.Body`
	_, _ = io.ReadAll(io.NopCloser(r.Body))          // want `unbounded read of http.Request.Body`

	lines := bufio.NewReaderSize(r.Body, 4096)
	_, _ = io.ReadAll(lines) // want `unbounded read of http.Request.Body`
}

// A limit on the body is none on what comes out of it.
func badInflated(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)

	plain, _ := zlib.NewReader(r.Body)
	_, _ = io.ReadAll(plain)                    // want `unbounded read of a decompressed request body risks decompression bombs`
	_, _ = io.ReadAll(flate.NewReader(r.Body))  // want `unbounded read of a decompressed request body risks decompression bombs`

	raw, _ := io.ReadAll(r.Body)
	again, _ := zlib.NewReader(bytes.NewReader(raw))
	_, _ = io.ReadAll(bufio.NewReader(again)) // want `unbounded read of a decompressed request body risks decompression bombs`

	unzipped, _ := gzip.NewReader(r.Body)
	_, _ = io.ReadAll(bufio.NewReader(unzipped)) // want `unbounded read of \*gzip.Reader risks decompression bombs`
}

func goodInflated(r *http.Request, stored *os.File) {
	plain, _ := zlib.NewReader(r.Body)
	_, _ = io.ReadAll(io.LimitReader(plain, maxBody+1))

	kept, _ := zlib.NewReader(stored)
	_, _ = io.ReadAll(kept)
}

type traced struct{ next http.RoundTripper }

// The program made this request, and its body.
func (t traced) RoundTrip(req *http.Request) (*http.Response, error) {
	_, _ = io.ReadAll(req.Body)

	return t.next.RoundTrip(req)
}

var send = func(req *http.Request) (*http.Response, error) {
	_, err := io.ReadAll(req.Body)

	return nil, err
}

func goodMade() ([]byte, error) {
	req, err := http.NewRequest(http.MethodPost, "https://example.com", strings.NewReader("a"))
	if err != nil {
		return nil, err
	}

	return io.ReadAll(req.Body)
}

func goodKeptBytes(w http.ResponseWriter, r *http.Request) {
	raw, _ := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
	r.Body = io.NopCloser(bytes.NewReader(raw))
	_, _ = io.ReadAll(r.Body)
}

func goodKeptBuffer(r *http.Request, buf bytes.Buffer) {
	r.Body = io.NopCloser(&buf)
	_, _ = io.ReadAll(r.Body)
}

func goodLimitedReader(r *http.Request) {
	r.Body = io.NopCloser(&io.LimitedReader{R: r.Body, N: 1 << 20})
	_, _ = io.ReadAll(r.Body)
}
