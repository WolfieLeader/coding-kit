package a

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"hash"
)

// badMAC is crypto/hmac's example with bytes.Equal in place of hmac.Equal.
func badMAC(message, messageMAC, key []byte) bool {
	mac := hmac.New(sha256.New, key)
	mac.Write(message)
	expectedMAC := mac.Sum(nil)

	return bytes.Equal(messageMAC, expectedMAC) // want "compare secrets in constant time"
}

func badSumInline(h hash.Hash, got []byte) bool {
	var want []byte
	want = h.Sum(nil)

	return string(got) == string(h.Sum(nil)) || bytes.Equal(got, want) // want "compare secrets in constant time" "compare secrets in constant time"
}

type signup struct {
	Password        string
	PasswordConfirm string
}

// Both fields come from the same request: the caller knows them both.
func goodConfirm(r signup, p *signup) bool {
	return r.Password != r.PasswordConfirm || p.Password == p.PasswordConfirm
}
