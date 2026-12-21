package a

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"hash/crc32"
	"net/http"
)

// badMAC is crypto/hmac's example with bytes.Equal in place of hmac.Equal.
func badMAC(message, messageMAC, key []byte) bool {
	mac := hmac.New(sha256.New, key)
	mac.Write(message)
	expectedMAC := mac.Sum(nil)

	return bytes.Equal(messageMAC, expectedMAC) // want "compare secrets in constant time"
}

func badInline(key, got []byte) bool {
	return string(got) == string(hmac.New(sha256.New, key).Sum(nil)) // want "compare secrets in constant time"
}

// badWebhook checks a webhook's signature header the way many handlers do.
func badWebhook(r *http.Request, body, key []byte) bool {
	mac := hmac.New(sha256.New, key)
	mac.Write(body)
	expectedMAC := hex.EncodeToString(mac.Sum(nil))
	if r.Header.Get("X-Hub-Signature-256") == "sha256="+expectedMAC { // want "compare secrets in constant time"
		return true
	}

	got := r.Header.Get("X-Signature")
	if got == hex.EncodeToString(mac.Sum(nil)) { // want "compare secrets in constant time"
		return true
	}

	return got == base64.StdEncoding.EncodeToString(mac.Sum(nil)) // want "compare secrets in constant time"
}

// A checksum guards against corruption, not an attacker: anyone can compute it.
func goodChecksum(data, want []byte, sum uint32) bool {
	h := sha256.New()
	h.Write(data)
	if bytes.Equal(h.Sum(nil), want) {
		return true
	}

	c := crc32.NewIEEE()
	c.Write(data)

	return bytes.Equal(c.Sum(nil), want) || hex.EncodeToString(h.Sum(nil)) == string(want)
}

type signup struct {
	Password        string
	PasswordConfirm string
}

// Both fields come from the same request: the caller knows them both.
func goodConfirm(r signup, p *signup) bool {
	return r.Password != r.PasswordConfirm || p.Password == p.PasswordConfirm
}
