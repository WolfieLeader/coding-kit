package a

import (
	"context"
	"encoding/json/v2"
	"fmt"
	"net/http"
	"strings"
)

// A variable holds what the function put in it.
func goodBuilt(w http.ResponseWriter, u User, row Row) {
	fresh := User{ID: u.ID}
	json.MarshalWrite(w, fresh)

	pointer := &Row{ID: row.ID}
	json.MarshalWrite(w, pointer)

	var empty User
	empty.ID = u.ID
	json.MarshalWrite(w, &empty)

	masked := User{ID: u.ID}
	masked.Password = "********"
	json.MarshalWrite(w, map[string]any{"user": masked})

	page := Page{Rows: []*Row{{ID: row.ID}}}
	page.Next = &Page{}
	json.MarshalWrite(w, page)
}

func badBuilt(w http.ResponseWriter, u User, fill func(*User), scan func(...any)) {
	late := User{ID: u.ID}
	late.Password = u.Password
	json.MarshalWrite(w, late) // want `sends the field Password`

	filled := User{ID: u.ID}
	fill(&filled)
	json.MarshalWrite(w, filled) // want `sends the field Password`

	var scanned User
	scan(&scanned.ID, &scanned.Password)
	json.MarshalWrite(w, scanned) // want `sends the field Password`

	pointer := &User{ID: u.ID}
	fill(pointer)
	json.MarshalWrite(w, pointer) // want `sends the field Password`

	loaded := User{ID: u.ID}
	loaded.load()
	json.MarshalWrite(w, loaded) // want `sends the field Password`

	copied := u
	json.MarshalWrite(w, copied) // want `sends the field Password`

	admin := Admin{Level: 1}
	admin.User = u
	json.MarshalWrite(w, admin) // want `sends the field Password`

	one, _ := find()
	json.MarshalWrite(w, one) // want `sends the field Password`

	for _, each := range []User{u} {
		json.MarshalWrite(w, each) // want `sends the field Password`
	}
}

func (u *User) load() { u.Password = "x" }

func find() (User, error) { return User{}, nil }

func sanitize(u User) User { return User{ID: u.ID} }

func (u User) Sanitized() User { return User{ID: u.ID} }

func stripeUser(u User) User { return u }

type Creds struct {
	Password string `json:"password"`
}

type Account struct {
	ID    string `json:"id"`
	Creds *Creds `json:"creds,omitempty"`
}

func goodRemoved(w http.ResponseWriter, u, v User, acc Account) {
	json.MarshalWrite(w, sanitize(u))
	json.MarshalWrite(w, u.Sanitized())

	s := sanitize(u)
	json.MarshalWrite(w, s)

	v = sanitize(v)
	json.MarshalWrite(w, v)

	acc.Creds = nil
	json.MarshalWrite(w, acc)
}

func badRemoved(w http.ResponseWriter, u User, acc Account) {
	json.MarshalWrite(w, stripeUser(u)) // want `sends the field Password`
	json.MarshalWrite(w, acc)           // want `sends the field Password`
}

type omit *struct{}

// The outer password wins, and it is empty.
type override struct {
	User
	Password omit `json:"password,omitempty"`
}

type entry struct {
	ID   string `json:"id"`
	User User   `json:"-"`
}

func goodHidden(w http.ResponseWriter, u User) {
	json.MarshalWrite(w, override{User: u})
	json.MarshalWrite(w, []*entry{{ID: u.ID, User: u}})
	json.MarshalWrite(w, []entry{{ID: u.ID, User: u}})
}

// Text about a password is no password.
type LoginErrors struct {
	Password string `json:"password,omitempty"`
}

type Links struct {
	ResetPassword  string `json:"reset_password"`
	ForgotPassword string `json:"forgot_password"`
}

type Form struct {
	Errors struct {
		Password string `json:"password"`
	} `json:"errors"`
}

func goodAbout(w http.ResponseWriter, errs LoginErrors, links Links, form Form) {
	json.MarshalWrite(w, errs)
	json.MarshalWrite(w, links)
	json.MarshalWrite(w, form)
	fmt.Fprintf(w, "<p>%s</p>", errs.Password)
	fmt.Fprintf(w, "<p>%s</p>", form.Errors.Password)
}

// A language model answers in tokens.
func goodStream(ctx context.Context, w http.ResponseWriter, tokens []string, ch chan string, each func(func(token string))) {
	for _, token := range tokens {
		fmt.Fprint(w, token)
	}

	for token := range ch {
		fmt.Fprint(w, token)
	}

	select {
	case token := <-ch:
		fmt.Fprint(w, token)
	case <-ctx.Done():
	}

	each(func(token string) { fmt.Fprint(w, token) })
}

func goodParts(w http.ResponseWriter, u Hidden, secret map[string]string, password string) {
	fmt.Fprint(w, secret["username"])

	for i := range password {
		fmt.Fprint(w, i)
	}

	token, err := json.Marshal(u)
	if err != nil {
		return
	}
	w.Write(token)
}

func badToken(w http.ResponseWriter, u User, token string) {
	fmt.Fprint(w, token) // want `token is the whole answer`

	secret, _ := json.Marshal(u)
	w.Write(secret) // want `sends the field Password`
}

// Go gives a += b no type of its own.
func goodSum[T ~int | ~float64](w http.ResponseWriter, list []T, names []string) {
	var total T
	for _, n := range list {
		total += n
	}
	json.MarshalWrite(w, total)

	var all string
	for _, name := range names {
		all += name
	}
	fmt.Fprint(w, all)
	fmt.Fprint(w, strings.ToUpper(all))
}

// Each field leads back to the type: a path for each order of them never ends.
type node struct {
	A, B, C, D, E, F, G, H, I, J, K, L, M, N, O, P, Q, R, S, T *node
	Name                                                       string
}

func goodGraph(w http.ResponseWriter, n *node) { json.MarshalWrite(w, n) }

type deep struct {
	A struct {
		B struct {
			C struct {
				D struct {
					E struct {
						F struct{ G struct{ H struct{ I User } } }
					}
				}
			}
		}
	}
}

func badDeep(w http.ResponseWriter, d deep) {
	json.MarshalWrite(w, d) // want `sends the field Password`
}

func goodList(w http.ResponseWriter, users []User) {
	out := make([]User, 0, len(users))
	for _, u := range users {
		out = append(out, User{ID: u.ID})
	}
	json.MarshalWrite(w, out)

	some := new(User)
	some.ID = users[0].ID
	json.MarshalWrite(w, some)
}

func badList(w http.ResponseWriter, users []User) {
	out := []User{}
	for _, u := range users {
		out = append(out, u)
	}
	json.MarshalWrite(w, out) // want `sends the field Password`

	all := append([]User{}, users...)
	json.MarshalWrite(w, all) // want `sends the field Password`

	first := make([]User, 1)
	first[0] = users[0]
	json.MarshalWrite(w, first) // want `sends the field Password`

	each := make([]User, 1)
	(each[0]).Password = users[0].Password
	json.MarshalWrite(w, each) // want `sends the field Password`
}

type Login struct {
	*User
	Name string
}

func badDeepPut(w http.ResponseWriter, u User, load func() (User, error)) {
	admin := Admin{Level: 1}
	admin.Password = u.Password
	json.MarshalWrite(w, admin) // want `sends the field Password`

	pointed := &User{}
	*pointed = u
	json.MarshalWrite(w, pointed) // want `sends the field Password`

	shared := &User{}
	alias := shared
	alias.Password = u.Password
	json.MarshalWrite(w, shared) // want `sends the field Password`

	other := &User{}
	var again = other
	again.Password = u.Password
	json.MarshalWrite(w, other) // want `sends the field Password`

	var loaded, err = load()
	json.MarshalWrite(w, loaded) // want `sends the field Password`
	json.MarshalWrite(w, err)
}

func goodDeepPut(w http.ResponseWriter, u User) {
	hidden := override{}
	hidden.User.ID = u.ID
	json.MarshalWrite(w, hidden)

	admin := Admin{Level: 1}
	admin.ID = u.ID
	admin.Password = ""
	json.MarshalWrite(w, admin)

	entries := []entry{{ID: u.ID}}
	entries[0].User = u
	json.MarshalWrite(w, entries)
}

func ownPackage(w http.ResponseWriter) {
	json.MarshalWrite(w, packageUser) // want `sends the field Password`
}

var packageUser = User{}

type matrix struct{ Rows [2]map[string]User }

func badMatrix(w http.ResponseWriter, m matrix) {
	json.MarshalWrite(w, m) // want `sends the field Password`
}
