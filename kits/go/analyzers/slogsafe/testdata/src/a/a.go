package a

import (
	"log/slog"
	"net/http"
	"net/url"
	"time"
)

type User struct {
	ID           string
	PasswordHash string
}

type SafeUser struct {
	ID string
}

func (u SafeUser) LogValue() slog.Value {
	return slog.StringValue(u.ID)
}

func bad(r *http.Request, u User) {
	slog.Info("req", "url", r.URL.String())             // want "logging raw URL or query string"
	slog.Info("req", "query", r.URL.RawQuery)           // want "logging raw URL or query string"
	slog.Info("req", "uri", r.RequestURI)               // want "logging raw URL or query string"
	slog.Info("req", slog.Any("params", r.URL.Query())) // want "logging raw URL or query string"
	slog.Info("req", "headers", r.Header)               // want "logging net/http.Header"
	slog.Info("user", slog.Any("user", u))              // want "logging struct a.User directly"
	slog.Info("user", "user", &u)                       // want "logging struct \\*a.User directly"
}

func badURL(r *http.Request, u *url.URL, v url.URL) {
	slog.Info("req", "url", r.URL)              // want "logging raw URL or query string"
	slog.Info("req", slog.Any("u", u))          // want "logging raw URL or query string"
	slog.Info("req", "u", v)                    // want "logging raw URL or query string"
	slog.Info("req", "form", r.Form)            // want "logging raw URL or query string"
	slog.Info("req", "form", &r.Form)           // want "logging raw URL or query string"
	slog.Info("req", "user", u.User)            // want "logging raw URL or query string"
	slog.Info("req", "url", u.Redacted())       // want "logging raw URL or query string"
	slog.Info("req", "form", r.Form.Encode())   // want "logging raw URL or query string"
	slog.Info("req", "name", u.User.Username()) // a user name alone holds no secret
}

func good(r *http.Request, u SafeUser, err error) {
	slog.Info("req", "path", r.URL.Path, "host", r.Host, "at", time.Now())
	slog.Info("user", slog.Any("user", u), slog.Any("err", err))
	slog.Info("hdr", "ua", r.Header.Get("User-Agent"))
}

type redacted string

func (redacted) LogValue() slog.Value { return slog.StringValue("[redacted]") }

func hashOf(s string) string { return s[:0] }

func badSecret(token string, raw []byte) {
	slog.Info("login", "password", token)              // want "logging a field named for a secret"
	slog.Info("login", "accessToken", token)           // want "logging a field named for a secret"
	slog.Info("login", slog.String("api_key", token))  // want "logging a field named for a secret"
	slog.Default().With("Authorization", string(raw))  // want "logging a field named for a secret"
	slog.Info("login", slog.Any("client_secret", raw)) // want "logging a field named for a secret"
}

func goodSecret(token string, used int, present bool) {
	slog.Info("login", "password", "[redacted]", "token", redacted(token), "secret", hashOf(token))
	slog.Info("login", "token", present, "tokens", used, "token_type", token, "next_page_token", token)
}

type counts struct {
	Added, Removed int
	Dry            bool
	Took           time.Duration
}

func goodCounts(c counts) { slog.Info("done", "counts", c) }
