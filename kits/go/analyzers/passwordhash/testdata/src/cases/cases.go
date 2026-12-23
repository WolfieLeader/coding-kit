// Package cases holds forms that a first version of the rule missed, or reported though they are right.
package cases

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/sha512"
	"crypto/subtle"
	"encoding/hex"
	"io"
	"net/http"

	"golang.org/x/crypto/bcrypt"
)

type userRow struct {
	PasswordHash []byte
	Password     string
}

func basic(password string) string {
	s := sha256.Sum256([]byte(password)) // want `this hash is made to be fast: with a leaked ta`
	return hex.EncodeToString(s[:])
}

func loginConstanttime(u userRow, password string) bool {
	sum := sha256.Sum256([]byte(password)) // want `this hash is made to be fast: with a leaked ta`
	return subtle.ConstantTimeCompare(sum[:], u.PasswordHash) == 1
}

func loginHmacEqual(u userRow, password string) bool {
	sum := sha256.Sum256([]byte(password)) // want `this hash is made to be fast: with a leaked ta`
	return hmac.Equal(sum[:], u.PasswordHash)
}

func formvalueDirect(r *http.Request) [32]byte { return sha256.Sum256([]byte(r.FormValue("password"))) } // want `this hash is made to be fast: with a leaked ta`

func newWrite(password string) []byte {
	h := sha512.New()
	h.Write([]byte(password)) // want `this hash is made to be fast: with a leaked ta`
	return h.Sum(nil)
}

func newWritestring(u userRow) []byte {
	h := sha256.New()
	io.WriteString(h, u.Password) // want `this hash is made to be fast: with a leaked ta`
	return h.Sum(nil)
}

func sumOf(password string) []byte { return sha256.New().Sum([]byte(password)) } // want `this hash is made to be fast: with a leaked ta`

func bytesParam(passwordBytes []byte) [32]byte { return sha256.Sum256(passwordBytes) } // want `this hash is made to be fast: with a leaked ta`

type creds struct{ p string }

func (c creds) GetPassword() string { return c.p }

func getter(c creds) [32]byte { return sha256.Sum256([]byte(c.GetPassword())) } // want `this hash is made to be fast: with a leaked ta`

func hmacPepper(password string, key []byte) []byte {
	m := hmac.New(sha256.New, key)
	m.Write([]byte(password)) // want `this hash is made to be fast: with a leaked ta`
	return m.Sum(nil)
}

func legacyBranch(password string, legacy bool) []byte {
	if legacy {
		s := sha256.Sum256([]byte(password)) // want `this hash is made to be fast: with a leaked ta`
		return s[:]
	}
	b, _ := bcrypt.GenerateFromPassword([]byte(password), 10)
	return b
}

func prehash(password string) []byte {
	s := sha256.Sum256([]byte(password))
	b, _ := bcrypt.GenerateFromPassword([]byte(hex.EncodeToString(s[:])), 10)
	return b
}

func basicauthTwoFuncs(r *http.Request, want [32]byte) bool {
	_, pass, _ := r.BasicAuth()
	got := sha256.Sum256([]byte(pass))
	return subtle.ConstantTimeCompare(got[:], want[:]) == 1
}

func configPrint(dbPassword string) string {
	s := sha256.Sum256([]byte("pool|" + dbPassword))
	return hex.EncodeToString(s[:8])
}
