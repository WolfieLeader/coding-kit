// Package plain answers with plain text.
package plain

import (
	"archive/tar"
	"bytes"
	"fmt"
	"io"
	"net/http"
)

type session struct{ AccessToken, RefreshToken, ID string }

func bad(w http.ResponseWriter, accessToken string, apiKey []byte, s session) {
	fmt.Fprint(w, accessToken)          // want `accessToken is the whole answer`
	fmt.Fprintln(w, s.RefreshToken)     // want `RefreshToken is the whole answer`
	fmt.Fprintf(w, "%s\n", accessToken) // want `accessToken is the whole answer`
	io.WriteString(w, accessToken)      // want `accessToken is the whole answer`
	w.Write(apiKey)                     // want `apiKey is the whole answer`
	w.Write([]byte(s.AccessToken))      // want `AccessToken is the whole answer`

	body := []byte(accessToken)
	w.Write(body) // want `accessToken is the whole answer`
}

func badPassword(w http.ResponseWriter, password, passwordHash string) {
	fmt.Fprintf(w, "Welcome! Your password is %s", password) // want `the answer sends password to whoever asks`
	fmt.Fprint(w, "hash: ", passwordHash)                    // want `the answer sends passwordHash to whoever asks`
	w.Write([]byte("password: " + password))                 // want `the answer sends password to whoever asks`
}

func badBuilt(w http.ResponseWriter, password string) {
	io.WriteString(w, fmt.Sprintf("password: %s", password)) // want `the answer sends password to whoever asks`
	fmt.Fprint(w, password == "")
	fmt.Fprint(w, fmt.Sprint())
	fmt.Fprint(w, fmt.Sprintf("access_token=%s", password[:0]))
}

func send(w http.ResponseWriter, text string) { io.WriteString(w, text) }

func badHelper(w http.ResponseWriter, apiKey string) {
	send(w, apiKey) // want `apiKey is the whole answer`
	send(w, "ok")
}

// A name in the answer says that the endpoint means to hand it over.
func goodNamed(w http.ResponseWriter, accessToken string) {
	fmt.Fprintf(w, `{"access_token":%q}`, accessToken)
	fmt.Fprint(w, "token: ", accessToken)
	w.Write([]byte("token=" + accessToken))
}

type Token string

func (Token) String() string { return "***" }

func pair() (io.Writer, string) { return nil, "" }

func good(w http.ResponseWriter, csrfToken, nextPageToken string, tokenCount int, accessToken Token) {
	fmt.Fprint(w, csrfToken)
	fmt.Fprint(w, nextPageToken)
	fmt.Fprint(w, tokenCount)
	fmt.Fprint(w, accessToken)
	fmt.Fprint(w)
	fmt.Fprintf(w, "done")
	fmt.Fprintf(w, csrfToken)
	fmt.Fprint(pair())

	const apiKey = "written here"
	fmt.Fprint(w, apiKey)
	secretKey := "in the code for everyone"
	fmt.Fprint(w, secretKey)
}

type csrf struct{}

func (csrf) Token(*http.Request) string { return "" }

func newToken() string { return "" }

func tokens(w http.ResponseWriter, r *http.Request, csrf csrf) {
	token := newToken()
	fmt.Fprint(w, token) // want `token is the whole answer`

	forPage := csrf.Token(r)
	fmt.Fprint(w, forPage)
	secretToken := csrf.Token(r)
	fmt.Fprint(w, secretToken)
}

func goodPlaces(out io.Writer, buf *bytes.Buffer, archive *tar.Writer, accessToken, password string) {
	fmt.Fprint(out, accessToken)
	buf.WriteString(password)
	archive.Write([]byte(password))
	fmt.Println(accessToken)
}

type account struct{ Password string }

func (a account) masked() string { return "***" }

func maskPassword(string) string { return "***" }

func goodMasked(w http.ResponseWriter, a account, password string) {
	fmt.Fprintf(w, "password: %s", a.masked())
	fmt.Fprintf(w, "password: %s", maskPassword(password))
	fmt.Fprintf(w, "length: %d", len(password))
}

// These go around in circles.
func strange(w io.Writer, n int) {
	for range n {
		w = io.MultiWriter(w, w)
		w = newWriter(w)
	}
	fmt.Fprint(w, "x")
}

func newWriter(w io.Writer) io.Writer { return w }

func NewWriter(w io.Writer) io.Writer { return w }

func circle(w io.Writer, accessToken string) {
	w = NewWriter(w)
	accessToken = accessToken + ""
	fmt.Fprint(w, accessToken)
	body := []byte(accessToken)
	body = []byte(body)
	w.Write(body)
}
