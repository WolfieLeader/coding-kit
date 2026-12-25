# secretanswer

Keep passwords, their hashes and bare tokens out of an answer.

**Severity:** 🟠 High · **Stack:** HTTP · **Runs:** Always

## Why

A row of the database that goes into an answer as it is takes its `password_hash` along, and whoever gets the hash can test guesses against it for as long as they like.

## ❌ Bad

```go
import (
	"encoding/json/v2"
	"net/http"
)

type User struct {
	ID           string `json:"id"`
	PasswordHash string `json:"password_hash"`
}

func show(w http.ResponseWriter, user User) error {
	return json.MarshalWrite(w, user)
}
```

```go
import (
	"fmt"
	"net/http"
)

func debug(w http.ResponseWriter, accessToken string) {
	fmt.Fprint(w, accessToken)
}
```

## ✅ Good

```go
import (
	"encoding/json/v2"
	"net/http"
)

type User struct {
	ID           string `json:"id"`
	PasswordHash string `json:"-"`
}

func show(w http.ResponseWriter, user User) error {
	return json.MarshalWrite(w, user)
}
```

An endpoint may hand its owner a new token. The name in the answer says that it means to.

```go
import (
	"encoding/json/v2"
	"net/http"
)

type Login struct {
	AccessToken string `json:"access_token"`
}

func login(w http.ResponseWriter, accessToken string) error {
	return json.MarshalWrite(w, Login{AccessToken: accessToken})
}
```

## Details

Two things in what is written to an `http.ResponseWriter`:

- **JSON with a password or its hash:** a text field whose name ends in `password`, `passwd`, `passphrase` or `password_hash`, at any depth, through lists, maps and embedded structs, and inside `map[string]any{"user": user}`. A key counts like a field: `map[string]string{"password_hash": hash}`. It passes with `json:"-"`, when its type writes its own JSON (`MarshalJSON`, `MarshalJSONTo`, `MarshalText`), when the function empties it first (`user.Password = ""`, `user.Sanitize()`, `sanitize(user)`), and in a variable that this function builds without it: `out := User{ID: user.ID}`. Clearing `in.Password` does nothing for `account.Password`, and the `PasswordHash` beside it still counts.
- **Plain text:** a token, a key or another secret that is the whole answer (`fmt.Fprint(w, accessToken)`, `w.Write([]byte(apiKey))`), and a password or its hash also beside other text. A CSRF token and a public key are made for the page, and pass. So does a bare `token` from a loop, a channel or a callback, which is how the words of a language model arrive.

Text about a password passes in both: a field of a type such as `LoginErrors`, and names such as `reset_password`.

The answer is the `http.ResponseWriter`, a type that is one, and a writer or an encoder made for it: `gzip.NewWriter(w)`, `jsontext.NewEncoder(w)`. A function of the same package that writes its parameter into the answer counts too, such as `writeJSON(w, http.StatusOK, user)`. One from another package doesn't, and neither does a router's own `c.JSON(200, user)`.

These ways into an answer are not followed:

- a buffer that is written later: `w.Write(buf.Bytes())`, `buf.WriteTo(w)`
- `io.Copy(w, reader)` and `io.MultiWriter(w, file)`
- `http.Error(w, password, 500)`
- a function of your own with a variadic parameter: `reply(w, values...)`

`gosec`'s `G117` (2.30.0) has the field `Password` in `encoding/json`, so this analyzer leaves that one to it. `G117` doesn't know `password_hash`, `encoding/json/v2` or plain text.
