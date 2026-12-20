package a

import (
	"bytes"
	"crypto/hmac"
	"crypto/subtle"
	"strings"
)

type config struct {
	APIKey string
	Kind   int
}

func bad(token, want string, sig, expectedSignature []byte, cfg config, header string, mac []byte, hmacSum string) bool {
	if token == want { // want "compare secrets in constant time"
		return true
	}

	if bytes.Equal(sig, expectedSignature) { // want "compare secrets in constant time"
		return true
	}

	if header != cfg.APIKey { // want "compare secrets in constant time"
		return true
	}

	if strings.EqualFold(header, cfg.APIKey) { // want "compare secrets in constant time"
		return true
	}

	return string(mac) == string([]byte(hmacSum)) // want "compare secrets in constant time"
}

func good(token, want, name, other string, sig, expected []byte, a, b config) bool {
	if token == "" || len(token) == 0 {
		return false
	}

	if subtle.ConstantTimeCompare([]byte(token), []byte(want)) == 1 {
		return true
	}

	if hmac.Equal(sig, expected) {
		return true
	}

	if a.Kind == b.Kind {
		return true
	}

	const password = "fixed"

	return name == other && token != password
}

type secrets struct {
	AuthToken    string
	auth_token   string
	HMACKey      []byte
	CSRFToken    string
	SecretName   string
	TokenType    string
	APIKeyID     string
	NextToken    string
	ClientSecret string
}

func badWords(s secrets, apiToken, got string, key, sha256Signature []byte) bool {
	if got == s.AuthToken { // want "compare secrets in constant time"
		return true
	}

	if got == s.auth_token { // want "compare secrets in constant time"
		return true
	}

	if bytes.Equal(key, s.HMACKey) { // want "compare secrets in constant time"
		return true
	}

	if got != s.CSRFToken { // want "compare secrets in constant time"
		return true
	}

	if got == s.ClientSecret { // want "compare secrets in constant time"
		return true
	}

	if bytes.Equal(key, sha256Signature) { // want "compare secrets in constant time"
		return true
	}

	return apiToken == got // want "compare secrets in constant time"
}

// Lexer tokens, counts, page cursors and labels of a secret are no secrets.
func goodWords(s, t secrets, out, got, nextPageToken, pageToken, tokenizer string, reToks []string) bool {
	if bytes.Equal([]byte(out), formatTokens(reToks)) {
		return true
	}

	if out == lastTokens(reToks) || got == tokenizer {
		return true
	}

	if nextPageToken == got || pageToken != got || s.NextToken == t.NextToken {
		return true
	}

	return s.SecretName == t.SecretName || s.TokenType == t.TokenType || s.APIKeyID == t.APIKeyID
}

func formatTokens(toks []string) []byte { return []byte(strings.Join(toks, " ")) }

func lastTokens(toks []string) string { return toks[len(toks)-1] }
