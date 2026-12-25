package a

import (
	"bytes"
	"encoding/hex"
	"encoding/json/v2"
	"io"
	"net/http"
	"strings"
)

const hashKey = "password_hash"

func badMaps(w http.ResponseWriter, u User, row Row, hash string) {
	json.MarshalWrite(w, map[string]string{"password_hash": hash})                                 // want `the answer sends password_hash to whoever asks`
	json.MarshalWrite(w, map[string]any{"id": u.ID, "password": u.Password})                       // want `sends password to`
	json.MarshalWrite(w, map[string]any{hashKey: string(row.PasswordHash)})                        // want `sends password_hash to`
	json.MarshalWrite(w, map[string]any{"user": map[string]any{"passwordHash": row.PasswordHash}}) // want `sends passwordHash to`
	json.MarshalWrite(w, map[string]any{hashKey: hex.EncodeToString(row.PasswordHash)})            // want `sends password_hash to`
	json.MarshalWrite(w, struct{ User any }{map[string]string{"password": u.Password}})            // want `sends password to`

	out := map[string]any{"id": u.ID}
	out["password_hash"] = hash
	json.MarshalWrite(w, out) // want `sends password_hash to`

	half := map[string]any{"password": u.Password, "password_hash": hash}
	delete(half, "password")
	json.MarshalWrite(w, half) // want `sends password_hash to`
}

func goodMaps(w http.ResponseWriter, u User, hash, reason string, errs map[string]string, err error, key string) {
	json.MarshalWrite(w, map[string]string{"password": "must have 8 letters", "password_hash": ""})
	json.MarshalWrite(w, map[string]string{"password": err.Error()})
	json.MarshalWrite(w, map[string]any{"errors": map[string]string{"password": reason}})
	json.MarshalWrite(w, map[string]string{"password": errs["password"], "password_hash": redact(hash)})
	json.MarshalWrite(w, map[string]any{"password": u.Password != "", "reset_password": u.ID, key: hash, "commit_hash": hash})
	json.MarshalWrite(w, []string{0: hash})

	errs["password"] = reason
	json.MarshalWrite(w, errs)

	failures := map[string]string{}
	failures["password"] = reason
	json.MarshalWrite(w, failures)

	out := map[string]any{"password": u.Password, "password_hash": hash}
	out["password"] = nil
	delete(out, "password_hash")
	json.MarshalWrite(w, out)
}

func redact(string) string { return "***" }

// Not followed yet: docs/secretanswer.md lists these.
func unseen(w http.ResponseWriter, u User, password string) {
	var buf bytes.Buffer
	json.MarshalWrite(&buf, u)
	w.Write(buf.Bytes())
	io.Copy(w, strings.NewReader(password))
	json.MarshalWrite(io.MultiWriter(w, &buf), u)
	http.Error(w, password, http.StatusTeapot)
	variadic(w, u)
}

func variadic(w http.ResponseWriter, values ...any) { json.MarshalWrite(w, values[0]) }
