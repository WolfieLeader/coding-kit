// Package v1 answers with JSON from encoding/json.
package v1

import (
	"encoding/json"
	"net/http"
)

type User struct {
	ID           string `json:"id"`
	PasswordHash string `json:"password_hash"`
}

type Login struct {
	Password string `json:"password"`
}

func bad(w http.ResponseWriter, u User) {
	json.NewEncoder(w).Encode(u) // want `sends the field PasswordHash`

	enc := json.NewEncoder(w)
	enc.SetIndent("", "  ")
	enc.Encode(map[string]any{"user": u}) // want `sends the field PasswordHash`

	data, _ := json.MarshalIndent(u, "", "  ")
	w.Write(data) // want `sends the field PasswordHash`
}

// G117 of gosec has this one.
func reported(w http.ResponseWriter, l Login) { json.NewEncoder(w).Encode(l) }

type own struct{ PasswordHash string }

func (*own) MarshalJSON() ([]byte, error) { return []byte(`"hidden"`), nil }

// encoding/json calls the method of a pointer only where it can take the address.
func badAddress(w http.ResponseWriter, o own, byID map[string]own) {
	json.NewEncoder(w).Encode(o)    // want `sends the field PasswordHash`
	json.NewEncoder(w).Encode(byID) // want `sends the field PasswordHash`
}

func goodAddress(w http.ResponseWriter, o own, list []own) {
	json.NewEncoder(w).Encode(&o)
	json.NewEncoder(w).Encode(list)
}

type holder struct{ Inner own }

func goodAddressBuilt(w http.ResponseWriter, hash string) {
	o := own{PasswordHash: hash}
	json.NewEncoder(w).Encode(&o)
	json.NewEncoder(w).Encode(&holder{Inner: own{PasswordHash: hash}})
}
