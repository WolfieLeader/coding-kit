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

Unbounded reads of `http.Request.Body`, also through a variable (`body := r.Body`), and `*gzip.Reader` (decompression bombs). The fix it names: `http.MaxBytesReader` for request bodies, which fails past the limit; for gzip, read at most n+1 bytes and fail when more than n arrive, since `io.LimitReader` alone cuts the data with no error. For the other packers (`zlib`, `flate`, `bzip2`) and for files in a `zip` or `tar`, `gosec` G110 of the kit's `golangci-lint` profiles reports an `io.Copy` with no limit. A response body is left out: the program picked who answers. A handler behind `http.MaxBytesHandler` passes, and so does each one it hands the request on to. Around a mux, a handler that comes in a variable, or one that calls the next through an interface, it covers every handler of the package.

**A form with files.** `ParseMultipartForm` and `FormFile` of `net/http`, and `FormFile` of Gin, read the whole body and write to the disk what does not stay in memory (32 MB by default for `FormFile`, or `n` for `ParseMultipartForm(n)`). Because `n` limits only memory and not the total upload size, `ParseMultipartForm(n)` alone is reported too: set `http.MaxBytesReader` on `r.Body` before reading the form.

A middleware of your own that sets `r.Body = http.MaxBytesReader(w, r.Body, n)` and then runs the next handler counts the same way. The next handler is an `http.Handler`, an `http.HandlerFunc` or a `func(http.ResponseWriter, *http.Request)`. Another callback, such as `decode func(*http.Request) error`, says nothing about your handlers. When the package shows which handlers it gives to the middleware, `limit(http.HandlerFunc(upload))`, only those pass.

The limit has to stand on every way to the read. One in `if isLarge { … }`, in one case of a `switch` or in a loop counts only there. `if r.Body != nil { … }` counts everywhere, because without a body there is nothing to read.

**A helper passes when every caller limits the body first:**

| Helper | Verdict |
| --- | --- |
| `read(r)`, and each place in the package that calls it sets the limit before | ✅ passes |
| `read(r)`, and one place calls it without a limit | 🛑 reported |
| `read`, handed on as a value | 🛑 reported: any request can reach it |
| `ReadJSON(r)`, exported outside `package main` | 🛑 reported: another package can call it without a limit |

So keep such a helper unexported (outside `package main`), or set the limit in the helper itself.

**It can't see** a limit that another package sets, such as a middleware of your router. Set one in the handler too, or read the body through the kit's [`validate`](../../validate/README.md) module.
