# boundedio

Read a request's body and unpacked data only up to a limit.

**Severity:** 🟠 High · **Stack:** HTTP · **Runs:** Always

## Why

A caller can send as many bytes as they like, and a few kilobytes of gzip can unpack to gigabytes. Either one takes all the memory.

## ❌ Bad

```go
import (
	"io"
	"net/http"
)

func upload(w http.ResponseWriter, r *http.Request) ([]byte, error) {
	return io.ReadAll(r.Body)
}
```

```go
import (
	"compress/gzip"
	"io"
)

func unpack(gz *gzip.Reader) ([]byte, error) {
	return io.ReadAll(gz)
}
```

```go
import (
	"mime/multipart"
	"net/http"
)

func photo(w http.ResponseWriter, r *http.Request) (multipart.File, error) {
	file, _, err := r.FormFile("photo")

	return file, err
}
```

## ✅ Good

```go
import (
	"io"
	"net/http"
)

func upload(w http.ResponseWriter, r *http.Request) ([]byte, error) {
	return io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
}
```

```go
import (
	"mime/multipart"
	"net/http"
)

func photo(w http.ResponseWriter, r *http.Request) (multipart.File, error) {
	r.Body = http.MaxBytesReader(w, r.Body, 10<<20)
	file, _, err := r.FormFile("photo")

	return file, err
}
```

`io.LimitReader` alone cuts the data with no error, so read one byte more and check.

```go
import (
	"compress/gzip"
	"errors"
	"io"
)

const maxSize = 10 << 20

func unpack(gz *gzip.Reader) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(gz, maxSize+1))
	if err != nil {
		return nil, err
	}
	if len(data) > maxSize {
		return nil, errors.New("the file is too large")
	}

	return data, nil
}
```

## Details

Unbounded reads of `http.Request.Body`, also through a variable (`body := r.Body`), and `*gzip.Reader` (decompression bombs). The fix it names: `http.MaxBytesReader` for request bodies, which fails past the limit; for gzip, read at most n+1 bytes and fail when more than n arrive, since `io.LimitReader` alone cuts the data with no error. For the other packers (`zlib`, `flate`, `bzip2`) and for files in a `zip` or `tar`, `gosec` G110 of the kit's `golangci-lint` profiles reports an `io.Copy` with no limit. A response body is left out: the program picked who answers.

**A form with files.** `ParseMultipartForm` and `FormFile` of `net/http`, `FormFile` of Gin, and `FormFile` and `MultipartForm` of Echo, read the whole body and write to the disk what does not stay in memory (32 MB by default for `FormFile`, or `n` for `ParseMultipartForm(n)`). Because `n` limits only memory and not the total upload size, `ParseMultipartForm(n)` alone is reported too: set `http.MaxBytesReader` on `r.Body` before reading the form.

In Echo, `c.Request().Body` counts like `r.Body`.

The limit has to stand on every way to the read. One in `if isLarge { … }`, in one case of a `switch` or in a loop counts only there. `if r.Body != nil { … }` counts everywhere, because without a body there is nothing to read.

**A handler passes when each place that registers it puts a limit in front:**

| Registration | Verdict |
| --- | --- |
| `http.MaxBytesHandler(http.HandlerFunc(upload), n)`, or `limit(upload)` with a middleware of your own | ✅ passes |
| `mux.HandleFunc("/upload", upload)`, when all that leaves the function is `limit(mux)` | ✅ passes |
| `e.POST("/upload", upload, middleware.BodyLimit(n))` in Echo, and `r.POST("/upload", limit, upload)` in Gin | ✅ passes |
| `e.Use(limit)` or `g := e.Group("/files", limit)` before `POST`, in the same function | ✅ passes |
| `limit(upload)` in one place, and `upload` without it in another | 🛑 reported |
| `upload` in a map, in a struct, or in no place at all | 🛑 reported |

Your own middleware counts when it sets `r.Body = http.MaxBytesReader(w, r.Body, n)` on every way to `next`, and hands that request on. The next handler can be an `http.Handler`, a function, or an `echo.HandlerFunc`.

**It can't see** a limit that stands elsewhere: one that another function or package puts on the router, or that a caller sets before a helper such as `read(r)`. Set the limit in the handler or the helper too, or read the body through the kit's [`validate`](../../validate/README.md) module.
