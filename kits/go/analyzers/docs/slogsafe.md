# slogsafe

Log the fields you need, not whole URLs, headers and structs.

**Severity:** 🟠 High · **Stack:** Logging (slog) · **Runs:** Always

## Why

A query string and the headers carry tokens, and a struct shows every field that someone adds to it later.

## ❌ Bad

```go
import (
	"log/slog"
	"net/http"
)

func logRequest(r *http.Request) {
	slog.Info("request", "headers", r.Header)
}
```

```go
import "log/slog"

type User struct{ ID, Email string }

func logUser(user User) {
	slog.Info("signed in", "user", user)
}
```

## ✅ Good

```go
import (
	"log/slog"
	"net/http"
)

func logRequest(r *http.Request) {
	slog.Info("request", "method", r.Method, "path", r.URL.Path)
}
```

A type can say what may be logged.

```go
import "log/slog"

type User struct{ ID, Email string }

func (u User) LogValue() slog.Value { return slog.StringValue(u.ID) }

func logUser(user User) {
	slog.Info("signed in", "user", user)
}
```

## Details

Logging raw URLs or queries (`r.URL`, `r.URL.String()`, `r.URL.Redacted()`, `r.URL.RawQuery`, `r.URL.Query()`, `r.URL.User`, `r.Form`, `r.Form.Encode()`, `r.RequestURI`), `net/http.Header`, structs without `slog.LogValuer`/`error`/`fmt.Stringer` (a struct of only numbers and flags passes), a list or a map of such structs, where slog doesn't call `LogValue`, or a field whose name ends in a secret (`auth_token`, `x-api-key`) unless a redacting or hashing call hides the value. A `url.URL` is reported though it is a `fmt.Stringer`: `String` keeps the password and the query.
