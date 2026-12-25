package a

import (
	"go/token"
	"log/slog"
	"net"
	"net/http"
	"os"
)

// String hides nothing here: no field is named for a secret.
type key struct{ Namespace, Name string }

func (k key) String() string { return k.Namespace + "/" + k.Name }

type account2 struct {
	Name  string
	Inner struct{ Token string }
}

func (a account2) String() string { return a.Name }

type loop struct {
	Name string
	Next *loop
}

func (l loop) String() string { return l.Name }

func goodStrings(k key, at token.Position, ipnet *net.IPNet, addr *net.TCPAddr, l loop, list []key) {
	slog.Info("seen", "key", k, "at", at, "net", ipnet, "addr", addr, "loop", l, "keys", list)
}

func badStrings(a account2) {
	slog.Info("seen", "account", a) // want "logging struct a.account2 directly"
}

type pointerJSON struct{ PasswordHash string }

func (*pointerJSON) MarshalJSON() ([]byte, error) { return []byte(`"hidden"`), nil }

// JSON can't take the address of what a map holds, so it doesn't call the method.
func badMap(byID map[string]pointerJSON) {
	slog.Info("seen", "accounts", byID) // want `logging map\[string\]a.pointerJSON writes every field`
}

func goodList(list []pointerJSON, byID map[string]*pointerJSON, lists map[string][]pointerJSON) {
	slog.Info("seen", "list", list, "accounts", byID, "lists", lists)
}

type deepSecrets struct {
	List  []*account2
	Pairs [2]map[string]string
}

func (deepSecrets) String() string { return "" }

type cleanDeep struct {
	Pairs [2]map[string]string
	Own   asText
}

func (cleanDeep) String() string { return "" }

func deepStrings(d deepSecrets, c cleanDeep, key string) {
	slog.Info("seen", "deep", d) // want "logging struct a.deepSecrets directly"
	slog.Info("seen", "clean", c)
	slog.Info("seen", key, c)
}

// JSON writes "***" for this field, and String hides it from the text handler.
type masked string

func (masked) MarshalText() ([]byte, error) { return []byte("***"), nil }

type maskedLogin struct {
	Name     string
	Password masked
	Token    *masked
}

func (l maskedLogin) String() string { return l.Name }

func goodMasked(l maskedLogin) { slog.Info("login", "login", l) }

type taggedHash struct {
	Name string
	H    string `json:"password_hash"`
}

func (h taggedHash) String() string { return h.Name }

func badTagged(h taggedHash) {
	slog.Info("login", "login", h) // want "logging struct a.taggedHash directly"
}

// The analyzer reads a value where it is logged: docs/slogsafe.md says so.
func unseen(cookie *http.Cookie) {
	env := os.Environ()
	slog.Info("seen", "env", env, "seen", cookie.Value)
}
