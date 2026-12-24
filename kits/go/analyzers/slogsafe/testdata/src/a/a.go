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

func unmask(s string) string { return s }

type hashMap map[string]string

func (m hashMap) get(id string) string { return m[id] }

type secret struct{ Name, Value string }

// Each of these gives the secret back, or never hid it.
func badHidden(token string, m hashMap, s secret) {
	slog.Info("login", "auth_token", token)     // want "logging a field named for a secret"
	slog.Info("login", "x-api-key", token)      // want "logging a field named for a secret"
	slog.Info("login", "token", unmask(token))  // want "logging a field named for a secret"
	slog.Info("login", "token", m.get("a"))     // want "logging a field named for a secret"
	slog.Info("login", "clientSecret", s.Value) // want "logging a field named for a secret"
}

func goodHidden(hashedToken string, s secret, err error) {
	slog.Info("login", "token", hashedToken, "secret", s.Name, "password", err)
	slog.Info("login", "time_to_first_token", hashedToken, "has_password", hashedToken)
}

type card struct {
	CVV   int
	Month int
}

func badNumber(c card) {
	slog.Info("paid", "card", c) // want "logging struct a.card directly"
}

type hidden struct{ Number string }

func (hidden) LogValue() slog.Value { return slog.StringValue("hidden") }

type cards []hidden

func (c cards) LogValue() slog.Value { return slog.IntValue(len(c)) }

// A list or a map writes the fields of each struct, and slog doesn't call
// LogValue there.
func badLists(list []card, byID map[string]*card, pages [2][]card, hiding []hidden) {
	slog.Info("paid", "cards", list)   // want `logging \[\]a.card writes every field of each a.card`
	slog.Info("paid", "cards", byID)   // want `logging map\[string\]\*a.card writes every field of each \*a.card`
	slog.Info("paid", "cards", pages)  // want `logging \[2\]\[\]a.card writes every field of each a.card`
	slog.Info("paid", "cards", hiding) // want `slog doesn't call LogValue inside a list or a map`
}

type tree map[string]tree

func goodLists(ids []string, tally []counts, names map[string]int, times []time.Time, own cards, files tree) {
	slog.Info("paid", "ids", ids, "tally", tally, "names", names, "times", times, "cards", own, "files", files)
}
