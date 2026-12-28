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

Unbounded reads of `http.Request.Body`, also through a variable (`body := r.Body`), and `*gzip.Reader` (decompression bombs). The fix it names: `http.MaxBytesReader` for request bodies, which fails past the limit; for gzip, read at most n+1 bytes and fail when more than n arrive, since `io.LimitReader` alone cuts the data with no error. A response body is left out: the program picked who answers. A handler behind `http.MaxBytesHandler` passes, and so does each one it hands the request on to. Around a mux, a handler that comes in a variable, or one that calls the next through an interface, it covers every handler of the package.

**A form with files.** `FormFile` of `net/http` and of Gin reads the whole body, and writes to the disk what is over 32 MB. A limit on the body passes, and so does your own `ParseMultipartForm(n)` before it. But `n` is only what stays in memory, and the rest still goes to the disk, so `http.MaxBytesReader` is the limit to set.

A middleware of your own that sets `r.Body = http.MaxBytesReader(w, r.Body, n)` and then runs the next handler counts the same way. The next handler is an `http.Handler`, an `http.HandlerFunc` or a `func(http.ResponseWriter, *http.Request)`. Another callback, such as `decode func(*http.Request) error`, says nothing about your handlers.

**A helper passes when every caller limits the body first:**

| Helper | Verdict |
| --- | --- |
| `read(r)`, and each place in the package that calls it sets the limit before | ✅ passes |
| `read(r)`, and one place calls it without a limit | 🛑 reported |
| `read`, handed on as a value | 🛑 reported: any request can reach it |
| `ReadJSON(r)`, exported outside `package main` | 🛑 reported: another package can call it without a limit |

So keep such a helper unexported (outside `package main`), or set the limit in the helper itself.

**It can't see** a limit that another package sets, such as a middleware of your router. Set one in the handler too, or read the body through the kit's [`validate`](../../validate/README.md) module.
