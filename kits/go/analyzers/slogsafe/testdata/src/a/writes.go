package a

import (
	"encoding/json/jsontext"
	"log/slog"
	"net"
	"net/http"
	"os"
	"strings"
)

// The JSON handler never calls String: it writes {"Password":"hunter2"}.
type login struct{ Name, Password string }

func (l login) String() string { return l.Name }

type failure struct{ Password string }

func (failure) Error() string { return "failed" }

type asJSON struct{ Password string }

func (asJSON) MarshalJSON() ([]byte, error) { return []byte(`"hidden"`), nil }

type asJSONTo struct{ Password string }

func (asJSONTo) MarshalJSONTo(enc *jsontext.Encoder) error {
	return enc.WriteToken(jsontext.String("hidden"))
}

type asText struct{ Password string }

func (asText) MarshalText() ([]byte, error) { return []byte("hidden"), nil }

// A value has only the methods of a value, so slog doesn't see this one.
type byPointer struct{ Password string }

func (*byPointer) LogValue() slog.Value { return slog.StringValue("hidden") }

func badWrites(l login, list []login, failures []failure, p byPointer) {
	slog.Info("login", "user", l)        // want "logging struct a.login directly"
	slog.Info("login", "user", &l)       // want "logging struct \\*a.login directly"
	slog.Info("login", "users", list)    // want `logging \[\]a.login writes every field of each a.login`
	slog.Info("login", "all", failures)  // want `logging \[\]a.failure writes every field of each a.failure`
	slog.Info("login", slog.Any("p", p)) // want "logging struct a.byPointer directly"
}

func goodWrites(l login, f failure, a asJSON, b asJSONTo, c asText, p *byPointer) {
	slog.Info("login", "user", l.String(), "err", f, "p", p)
	slog.Info("login", "a", a, "b", b, "c", c, "d", &a, "e", &b, "f", &c)
	slog.Info("login", "a", []asJSON{a}, "b", map[string]*asJSONTo{"b": &b}, "c", []asText{c})
}

// Neither handler shows more than String does: JSON leaves these fields out.
type closed struct {
	secret string
	Notes  string `json:"-"`
}

func (closed) String() string { return "closed" }

type open struct{ secret string }

type opened struct{ login }

func (opened) String() string { return "opened" }

func goodClosed(c closed, list []closed) { slog.Info("login", "c", c, "p", &c, "list", list) }

func badClosed(o open, e opened) {
	slog.Info("login", "o", o) // want "logging struct a.open directly"
	slog.Info("login", "e", e) // want "logging struct a.opened directly"
}

func badEnviron() {
	slog.Info("start", "env", os.Environ())                         // want "every variable of the environment"
	slog.Info("start", slog.Any("env", os.Environ()))               // want "every variable of the environment"
	slog.Info("start", "env", strings.Join(os.Environ(), "\n"))     // want "every variable of the environment"
	slog.Info("start", "variables", len(os.Environ()), "in", "env") // a count shows none of them
}

func badCookies(r *http.Request, cookie *http.Cookie) {
	slog.Info("seen", "session", cookie)             // want "logging an http.Cookie writes its value"
	slog.Info("seen", "session", *cookie)            // want "logging an http.Cookie writes its value"
	slog.Info("seen", "session", cookie.String())    // want "logging an http.Cookie writes its value"
	slog.Info("seen", "all", r.Cookies())            // want "logging an http.Cookie writes its value"
	slog.Info("seen", "cookie_name", cookie.Name)    // a name says nothing of the value
	slog.Info("seen", "address", net.ParseIP("::1")) // a list of bytes with a text of its own
}

type account struct{ ID, PasswordHash string }

func badHashes(a account, hash, hashedPassword string) {
	slog.Info("login", "password_hash", a.PasswordHash)    // want "logging the hash of a password or a code; leave it out"
	slog.Info("login", "passwordHash", hash)               // want "logging the hash of a password"
	slog.Info("login", "hashed_password", hashedPassword)  // want "logging the hash of a password"
	slog.Info("login", "password", a.PasswordHash)         // want "logging the hash of a password"
	slog.Info("login", slog.String("password-hash", hash)) // want "logging the hash of a password"
}

func goodHashes(a account, redact func(string) string) {
	slog.Info("login", "password_hash", redact(a.PasswordHash), "password_hash_algorithm", "argon2id")
	slog.Info("login", "commit_hash", a.ID, "has_password_hash", a.PasswordHash != "")
}
