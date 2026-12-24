package a

import (
	"encoding/json"
	"io"
	"net/http"
)

type user struct {
	Name    string `json:"name"`
	IsAdmin bool   `json:"isAdmin"`
}

type row struct {
	ID   int64  `db:"id"`
	Name string `db:"name"`
}

type hidden struct {
	Name    string `json:"name"`
	IsAdmin bool   `json:"-"`
}

type updateUserRequest struct {
	Name string
	Role string
}

func wrong(r *http.Request, saved *user) error {
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(saved); err != nil { // want `whoever sends the request sets IsAdmin too`
		return err
	}

	body, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	if err != nil {
		return err
	}

	var next row
	if err := json.Unmarshal(body, &next); err != nil { // want `whoever sends the request sets ID too`
		return err
	}

	return insertRow(&next)
}

func insertRow(*row) error { return nil }

func createUser(user) error { return nil }

func findUser(string) *user { return nil }

func wrongCreate(r *http.Request) error {
	in := &user{}
	if err := json.NewDecoder(r.Body).Decode(in); err != nil { // want `whoever sends the request sets IsAdmin too`
		return err
	}

	return createUser(*in)
}

// The body goes over what the database holds.
func wrongPatch(r *http.Request) error {
	saved := findUser(r.PathValue("id"))

	return json.NewDecoder(r.Body).Decode(saved) // want `whoever sends the request sets IsAdmin too`
}

// Only the fields that it names are kept.
func rightPicked(r *http.Request) error {
	in := &user{}
	if err := json.NewDecoder(r.Body).Decode(in); err != nil {
		return err
	}

	saved := findUser(r.PathValue("id"))
	saved.Name = in.Name

	return createUser(user{Name: in.Name})
}

// The server picks the owner and the key.
func rightOverwritten(r *http.Request) error {
	var next row
	if err := json.NewDecoder(r.Body).Decode(&next); err != nil {
		return err
	}

	next.ID = 7

	var in user
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		return err
	}

	in.IsAdmin = false

	if err := createUser(in); err != nil {
		return err
	}

	return insertRow(&next)
}

func right(r *http.Request, saved *user, file []byte) error {
	var in updateUserRequest
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		return err
	}

	var h hidden
	if err := json.NewDecoder(r.Body).Decode(&h); err != nil {
		return err
	}

	saved.Name = in.Name

	return json.Unmarshal(file, saved)
}

// The answer of another server isn't a request, though http.Response has a field Request.
func answer(res *http.Response, saved *user) error { return json.NewDecoder(res.Body).Decode(saved) }

var current user

func shared(r *http.Request) error {
	return json.NewDecoder(http.MaxBytesReader(nil, r.Body, 1<<20)).Decode(&current) // want `whoever sends the request sets IsAdmin too`
}

func copied(r *http.Request, stored user, queue <-chan user) error {
	next := stored
	if err := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 1<<20)).Decode(&next); err != nil { // want `whoever sends the request sets IsAdmin too`
		return err
	}

	queued := <-queue

	return json.NewDecoder(http.MaxBytesReader(nil, r.Body, 1<<20)).Decode(&queued) // want `whoever sends the request sets IsAdmin too`
}

func hides(r *http.Request) error {
	var in hidden
	if err := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 1<<20)).Decode(&in); err != nil {
		return err
	}

	return saveHidden(in)
}

func saveHidden(hidden) error { return nil }
