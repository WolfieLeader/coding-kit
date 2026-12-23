package a

import (
	"bytes"
	"crypto/ed25519"
	"crypto/hmac"
	"crypto/subtle"
	"errors"
)

type user struct{ admin bool }

func (u user) IsAdmin() bool { return u.admin }

func canEdit(user) bool { return false }

func verifySignature([]byte) bool { return false }

func verifyToken(string) error { return errors.New("no") }

func isolate(user) {}

func issue(user) bool { return false }

func dropped(u user, key ed25519.PublicKey, got, want []byte) {
	hmac.Equal(got, want)                 // want `nobody reads the answer of hmac\.Equal`
	subtle.ConstantTimeCompare(got, want) // want `nobody reads the answer of subtle\.ConstantTimeCompare`
	bytes.Equal(got, want)                // want `nobody reads the answer of bytes\.Equal`
	ed25519.Verify(key, got, want)        // want `nobody reads the answer of ed25519\.Verify`
	(u.IsAdmin())                         // want `nobody reads the answer of u\.IsAdmin`
	canEdit(u)                            // want `nobody reads the answer of canEdit`
	verifySignature(got)                  // want `nobody reads the answer of verifySignature`
	func() { hmac.Equal(got, want) }()    // want `nobody reads the answer of hmac\.Equal`
}

func read(u user, got, want []byte) bool {
	if !hmac.Equal(got, want) {
		return false
	}

	verifyToken("") // errcheck reports it
	isolate(u)
	issue(u)
	_ = subtle.ConstantTimeCompare(got, got)

	return u.IsAdmin() && canEdit(u)
}
