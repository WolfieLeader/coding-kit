// Package a answers with JSON from encoding/json/v2.
package a

import (
	"bufio"
	"bytes"
	"compress/gzip"
	"encoding/json/jsontext"
	"encoding/json/v2"
	"fmt"
	"io"
	"net/http"
	"os"
)

type User struct {
	ID       string `json:"id"`
	Password string `json:"password"`
}

type Row struct {
	ID           string `json:"id"`
	PasswordHash []byte `json:"password_hash,omitzero"`
}

type Page struct {
	Rows []*Row `json:"rows"`
	Next *Page  `json:"next"`
}

type Admin struct {
	User
	Level int `json:"level"`
}

func bad(w http.ResponseWriter, u User, row *Row, list []Row, byID map[string]Row, page Page, admin Admin) {
	json.MarshalWrite(w, u)     // want `the answer sends the field Password to whoever asks`
	json.MarshalWrite(w, &u)    // want `sends the field Password`
	json.MarshalWrite(w, row)   // want `sends the field PasswordHash`
	json.MarshalWrite(w, list)  // want `sends the field PasswordHash`
	json.MarshalWrite(w, byID)  // want `sends the field PasswordHash`
	json.MarshalWrite(w, page)  // want `sends the field PasswordHash`
	json.MarshalWrite(w, admin) // want `sends the field Password`

	json.MarshalWrite(w, map[string]any{"user": u})                    // want `sends the field Password`
	json.MarshalWrite(w, []any{1, u})                                  // want `sends the field Password`
	json.MarshalWrite(w, User{ID: u.ID, Password: u.Password})         // want `sends the field Password`
	json.MarshalWrite(w, &User{u.ID, u.Password})                      // want `sends the field Password`
	json.MarshalWrite(w, struct{ User any }{User: row})                // want `sends the field PasswordHash`
	json.MarshalWrite(w, Page{Rows: []*Row{{PasswordHash: nil}, row}}) // want `sends the field PasswordHash`
}

func badWays(w http.ResponseWriter, u User) {
	enc := jsontext.NewEncoder(w)
	json.MarshalEncode(enc, u) // want `sends the field Password`

	data, _ := json.Marshal(u)
	w.Write(data)                        // want `sends the field Password`
	io.WriteString(w, string(data))      // want `sends the field Password`
	fmt.Fprintf(w, "data: %s\n\n", data) // want `sends the field Password`

	zipped := gzip.NewWriter(w)
	json.MarshalWrite(zipped, u)             // want `sends the field Password`
	json.MarshalWrite(bufio.NewWriter(w), u) // want `sends the field Password`

	var out any = u
	json.MarshalWrite(w, out) // want `sends the field Password`
}

type recorder struct {
	http.ResponseWriter
	status int
}

func badOwnWriter(w *recorder, u User) {
	json.MarshalWrite(w, u) // want `sends the field Password`
}

func writeJSON(w http.ResponseWriter, status int, v any) error {
	w.WriteHeader(status)

	return json.MarshalWrite(w, v)
}

func ok[T any](w http.ResponseWriter, v T) { writeJSON(w, http.StatusOK, v) }

type server struct{}

func (server) reply(w http.ResponseWriter, v any) {
	data, err := json.Marshal(v)
	if err != nil {
		return
	}

	w.Write(data)
}

func badHelpers(s server, w http.ResponseWriter, u User) {
	writeJSON(w, http.StatusOK, u) // want `sends the field Password`
	ok(w, u)                       // want `sends the field Password`
	s.reply(w, u)                  // want `sends the field Password`
	writeJSON(w, http.StatusOK, u.ID)
}

type Hidden struct {
	ID       string
	Password string `json:"-"`
	password string
}

type Masked string

func (Masked) MarshalJSON() ([]byte, error) { return []byte(`"***"`), nil }

type Own struct{ Password string }

func (*Own) MarshalJSONTo(enc *jsontext.Encoder) error { return enc.WriteToken(jsontext.Null) }

type Facts struct {
	HasPassword  bool
	Password     bool `json:"password"`
	Secret       Masked
	PasswordHash Masked
	Policy       struct{ MinLength int } `json:"password_policy"`
	AccessToken  string                  `json:"access_token"`
}

type policy struct{ Min int }

type Settings struct {
	Password policy `json:"password"`
}

func good(w http.ResponseWriter, u User, h Hidden, own Own, f Facts, s Settings, mask func(string) string) {
	json.MarshalWrite(w, h)
	json.MarshalWrite(w, own)
	json.MarshalWrite(w, f)
	json.MarshalWrite(w, s)
	json.MarshalWrite(w, User{ID: u.ID})
	json.MarshalWrite(w, User{ID: u.ID, Password: "********"})
	json.MarshalWrite(w, User{ID: u.ID, Password: mask(u.Password)})
	json.MarshalWrite(w, map[string]any{"id": u.ID, "password": "required"})
	json.MarshalWrite(w, jsontext.Value(`{}`))
}

// Nobody asked for these over HTTP.
func goodPlaces(u User, out io.Writer) {
	json.MarshalWrite(os.Stdout, u)
	json.MarshalWrite(out, u)

	var body bytes.Buffer
	json.MarshalWrite(&body, u)
	http.Post("https://example.com/users", "application/json", &body)

	data, _ := json.Marshal(u)
	os.WriteFile("user.json", data, 0o600)
}

func goodCleared(w http.ResponseWriter, u User, list []Row) {
	u.Password = ""
	json.MarshalWrite(w, u)

	for i := range list {
		list[i].PasswordHash = nil
	}
	writeJSON(w, http.StatusOK, list)
}

func (u *User) Sanitize() { u.Password = "" }

func goodSanitized(w http.ResponseWriter, u User) {
	u.Sanitize()
	json.MarshalWrite(w, u)
}

func badClearedLater(w http.ResponseWriter, u User) {
	json.MarshalWrite(w, u) // want `sends the field Password`
	u.Password = ""
}

func badClearedOther(w http.ResponseWriter, u User, id string) {
	u.ID = ""
	u.Password = id
	json.MarshalWrite(w, u) // want `sends the field Password`
}
