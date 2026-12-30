package a

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
)

func signPayload(body, key []byte) string {
	mac := hmac.New(sha256.New, key)
	mac.Write(body)
	sum := mac.Sum(nil)

	return hex.EncodeToString(sum)
}

func versioned(body, key []byte) string { return "v1=" + signPayload(body, key) }

func trySign(body, key []byte) ([]byte, error) {
	if len(key) == 0 {
		return nil, errors.New("no key")
	}
	mac := hmac.New(sha256.New, key)
	mac.Write(body)

	return mac.Sum(nil), nil
}

type signer struct{ key []byte }

func (s signer) digest(body []byte) []byte {
	mac := hmac.New(sha256.New, s.key)
	mac.Write(body)

	return mac.Sum(nil)
}

func badHelper(r *http.Request, body, key []byte) bool {
	got := r.Header.Get("X-Sig")
	expected := signPayload(body, key)
	if got == expected { // want "compare secrets in constant time"
		return true
	}
	if got == versioned(body, key) { // want "compare secrets in constant time"
		return true
	}
	var want = "sha256=" + signPayload(body, key)
	if got != want { // want "compare secrets in constant time"
		return false
	}

	return bytes.Equal([]byte(got), signer{key}.digest(body)) // want "compare secrets in constant time"
}

func badHelperWithError(got, body, key []byte) bool {
	expected, err := trySign(body, key)

	return err == nil && bytes.Equal(got, expected) // want "compare secrets in constant time"
}

func checksum(body []byte) string {
	sum := sha256.Sum256(body)

	return hex.EncodeToString(sum[:])
}

// The database finds it by this hash, so nobody learns more from the time than whether there is one.
func hashKey(given string, pepper []byte) string {
	mac := hmac.New(sha256.New, pepper)
	mac.Write([]byte(given))

	return hex.EncodeToString(mac.Sum(nil))
}

// The function hands on another one, and no sum.
func signLater(body, key []byte) func() string {
	return func() string { return signPayload(body, key) }
}

func verifies(got, body, key []byte) bool {
	expected, err := trySign(body, key)

	return err == nil && hmac.Equal(got, expected)
}

func goodHelper(r *http.Request, stored string, body, key []byte) bool {
	got := r.Header.Get("X-Sig")

	return got == checksum(body) || stored == hashKey(got, key) || verifies([]byte(got), body, key) || signPayload(body, key) == ""
}
