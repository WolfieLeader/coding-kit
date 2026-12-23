// Package strange compiles, and few people write such code: names without a
// letter, one call that fills every argument, and variables made of themselves.
package strange

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/json"
	"fmt"
	"html/template"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"plugin"
	"strings"

	"github.com/golang-jwt/jwt/v5"
)

var _, __ = two()

type _ struct{ _ int }

type __9 struct {
	_       int
	__      bool `json:"__" db:"__"`
	IsAdmin bool
}

func _() {}

func __0() bool { return true }

func _1(_ string) (_ bool, _ error) { return true, nil }

func (__9) _() bool { return true }

func two() (string, string) { return "", "" }

func bytesTwo() ([]byte, []byte) { return nil, nil }

func claims() (jwt.SigningMethod, jwt.Claims) { return nil, nil }

func query() (context.Context, string) { return nil, "UPDATE a SET b = $1" }

func request() (context.Context, string, string, io.Reader) { return nil, "", "", nil }

func formatted() (string, any) { return "https://%s", nil }

func redirect() (http.ResponseWriter, *http.Request, string, int) { return nil, nil, "", 0 }

func parsed() (string, jwt.Keyfunc) { return "", nil }

func oneCallFillsAll(w http.ResponseWriter, db *sql.DB) {
	_ = strings.HasSuffix(two())
	_ = strings.Contains(two())
	_ = strings.EqualFold(two())
	w.Header().Set(two())
	w.Header().Add(two())
	hmac.Equal(bytesTwo())
	subtle.ConstantTimeCompare(bytesTwo())
	_ = jwt.NewWithClaims(claims())
	_, _ = jwt.Parse(parsed())
	_, _ = db.ExecContext(query())
	_, _ = db.QueryContext(query())
	_ = db.QueryRowContext(query())
	_, _ = http.NewRequestWithContext(request())
	_ = fmt.Sprintf(formatted())
	_, _ = fmt.Println(two())
	http.Redirect(redirect())
	slog.Info(formatted())
}

func madeOfThemselves(w http.ResponseWriter, r *http.Request, db *sql.DB, password string) (err error) {
	a, b := r.Host, r.FormValue("b")
	a, b = b, a
	a = a + a + b
	b += b + a
	link := "https://" + a
	link = link + link
	password = password + password
	_ = sha256.Sum256([]byte(password))
	_, _ = template.New(a).Parse(b)
	_, _ = plugin.Open(b)
	_, _ = http.Get(link)
	_ = (&url.URL{Host: a}).String()
	_, err = db.Exec("UPDATE a SET b = "+b, a)

	var n int
	n = n - n
	err = db.QueryRow("SELECT n FROM a").Scan(&n)
	n -= n
	_, err = db.Exec("UPDATE a SET n = $1", n)

	var self any
	self = &self
	err = json.NewDecoder(r.Body).Decode(&self)
	err = json.NewDecoder(r.Body).Decode(self)

	mine := jwt.MapClaims{}
	mine = mine
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, mine)

	var again func() bool
	again = func() bool { return again() }
	again()
	func() {}()

	for r := range 3 {
		_ = r
	}
	for range two2() {
	}
	if err := err; err != nil {
	}
	_ = os.Args

	return err
}

func two2() [2]string { return [2]string{} }

type loop struct{ *loop }

type list []list

type pointer *pointer

func recursive(l loop, more list, p pointer, w io.Writer) {
	_ = json.NewEncoder(w).Encode(l)
	_ = json.NewEncoder(w).Encode(more)
	slog.Info("", "l", l, "more", more, "p", p, "token", l.loop.loop.loop)
}

func generic[T any, P interface{ *T }](r *http.Request, t T, p P) bool {
	_ = json.NewDecoder(r.Body).Decode(p)
	_ = json.NewDecoder(r.Body).Decode(&t)

	return any(t) == any(p)
}

type api struct{ *http.Client }

// The address is made of itself.
func ofItself(ctx context.Context, link, other string, ids []string) {
	link = link + "/v1/items"
	link += "/x"
	link, other = other, link
	_, _ = http.Get(link)
	_, _ = api{}.Get(other)

	var all string
	for _, id := range ids {
		all = all + id
	}
	_, _ = http.NewRequestWithContext(ctx, "", all, nil)
}

type nested struct {
	jwt.Claims
	ExpiresAt        int
	RegisteredClaims jwt.Claims
}

func inItself(claims jwt.Claims) *jwt.Token {
	claims = nested{RegisteredClaims: claims}

	return jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
}
