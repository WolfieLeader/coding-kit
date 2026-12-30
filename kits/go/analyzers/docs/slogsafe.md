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

`slog.NewJSONHandler` never calls `String`: this writes `{"Name":"ada","Password":"hunter2"}`.

```go
import "log/slog"

type Login struct{ Name, Password string }

func (l Login) String() string { return l.Name }

func logLogin(login Login) {
	slog.Info("signed in", "login", login)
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

Reported in a call of `log/slog`:

- **A URL or its query:** `r.URL`, `r.URL.String()`, `r.URL.Redacted()`, `r.URL.RawQuery`, `r.URL.Query()`, `r.URL.User`, `r.Form`, `r.Form.Encode()`, `r.RequestURI`. A `url.URL` keeps the password and the query in its `String`.
- **Headers and cookies:** `net/http.Header`, and an `http.Cookie`, also in a list or as `cookie.String()`.
- **The environment:** `os.Environ()`, also in `strings.Join`.
- **A field named for a secret:** one whose name ends in `auth_token`, `x-api-key` and the like passes only when a call that redacts or hashes hides the value. The hash of a password (`password_hash`) is a secret itself, so there only a call that redacts or masks helps. A one-time code (`otp_code`, `reset_code`) and a private key as PEM (`signing_key_pem`) count too, and a `status_code` or a `cert_pem` doesn't.
- **A secret under a plain key:** `"value", password`, also after `text := password`, and `r.Header.Get("Authorization")` or `r.Header["Authorization"][0]`. A bare `token` passes there, because it can be one of a text or a page.
- **The whole body of a request:** what `io.ReadAll(r.Body)` gives, and the map or the `any` that it was decoded into with `encoding/json`, `encoding/json/v2` or the kit's `validate`. One field of it passes, and so does a variable that got something else since: `body = redact(body)`.
- **A whole struct,** unless it says how it is written, with `LogValue`, `Error`, `MarshalJSON`, `MarshalJSONTo` or `MarshalText`. `String` isn't one of them: a struct that has it, such as `token.Position`, passes only when JSON writes no text of it that is named for a secret. A method with a pointer receiver doesn't count for a value, because `slog` can't call it there. A struct of only numbers and flags passes. `slog.NewTextHandler` calls neither `MarshalJSON` nor `MarshalJSONTo`: with that handler, write a `LogValue`.
- **A list or a map of such structs,** where `slog` calls neither `LogValue` nor `Error` of what is in it.

It reads the value where it is logged, so it doesn't see `env := os.Environ()` that is logged by its name, or `cookie.Value` under a key that names no secret.
