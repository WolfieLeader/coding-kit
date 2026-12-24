# massassign

Decode a request into a type with only the fields that the caller may choose.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Always

## Why

`json.Decode` fills in every field that the body names. Whoever adds `"isAdmin": true` to a sign-up form is then an admin, although no page ever showed that field.

## ❌ Bad

```go
import (
	"encoding/json"
	"io"
	"net/http"
)

type user struct {
	Name    string `json:"name"`
	IsAdmin bool   `json:"isAdmin"`
}

func signUp(r *http.Request) error {
	var in user
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&in); err != nil {
		return err
	}

	return createUser(in)
}

func createUser(user) error { return nil }
```

## ✅ Good

```go
import (
	"encoding/json"
	"io"
	"net/http"
)

type user struct {
	Name    string `json:"name"`
	IsAdmin bool   `json:"isAdmin"`
}

type signUpRequest struct {
	Name string `json:"name"`
}

func signUp(r *http.Request) error {
	var in signUpRequest
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&in); err != nil {
		return err
	}

	return createUser(user{Name: in.Name})
}

func createUser(user) error { return nil }
```

## Details

A request's body that is decoded over a value which the server already holds, or into one that a function such as `createUser` or `insertRow` gets whole. The type has a field that says who someone is (`IsAdmin`, `Role`), also in a struct that it embeds, or it is a row of the database (`db`, `gorm` or `bun` tags, `gorm.Model`) with an `ID` in it. It knows `encoding/json` and `BindJSON`, `Bind`, `BodyParser` and the like of the web frameworks.

These pass: a handler that copies the fields it wants, one that sets the field itself after the body was read and on every way to the write (`in.OwnerID = user.ID`), one that checks it (`if in.Role != "member"`), a type that is named for what it takes (`UpdateUserRequest`), and a field that JSON leaves out (`json:"-"`). The `role` of a chat message isn't someone's right, and passes.
