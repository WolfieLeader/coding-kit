# httperrortext

Log a server error, and don't send its text.

**Severity:** 🟡 Medium · **Stack:** HTTP · **Runs:** Not with `CODING_KIT_ROLE=cli`

## Why

The text of an internal error can name hosts, users, file paths and SQL, and it goes to whoever asked.

## ❌ Bad

```go
import "net/http"

func fail(w http.ResponseWriter, err error) {
	http.Error(w, err.Error(), http.StatusInternalServerError)
}
```

## ✅ Good

```go
import (
	"log/slog"
	"net/http"
)

func fail(w http.ResponseWriter, err error) {
	slog.Error("request failed", "err", err)
	http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
}
```

## Details

An error's text sent with a constant 5xx status, in one of three ways: `http.Error(w, msg, code)`, your own function that gets the `ResponseWriter`, the status and the text, and any write to the `ResponseWriter`, or to an encoder made for it, after its `WriteHeader(code)` in the same block. The text can be `err.Error()`, an error passed to `fmt.Sprint`, `Sprintf` or `Sprintln`, or a variable that only ever holds such a text. A server error's text can name hosts, users, paths, SQL or secrets. Fix: log the error and send `http.StatusText(code)`. A 4xx (the caller's own mistake) and a status known only at run time are not reported. Nor is anything in a `cli`: its server answers the person who started the program, who needs to read what failed. `errors.Is(err, ErrBusy)` changes nothing, since `err` often wraps the database's error too.
