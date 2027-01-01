package a

import (
	"encoding/json"
	"net/http"
)

type member struct {
	Name    string `json:"name"`
	IsAdmin bool   `json:"isAdmin"`
}

func createMember(m *member) error { return write(m.Name) }

func write(name string) error { return nil }

func sign(m member) string {
	if m.IsAdmin {
		return "admin"
	}

	return m.Name
}

// What writes the row never reads IsAdmin, and the session that follows does.
func wrongSession(r *http.Request) (string, error) {
	var m member
	if err := json.NewDecoder(r.Body).Decode(&m); err != nil { // want `whoever sends the request sets IsAdmin too`
		return "", err
	}

	if err := createMember(&m); err != nil {
		return "", err
	}

	return sign(m), nil
}
