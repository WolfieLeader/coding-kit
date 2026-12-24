package a

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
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

type settings struct {
	APIKeyEnv      string
	TokenUsage     string
	TokenHash      string
	TokenEndpoint  string
	TokenLimitName string
	Token          string
}

type request struct{ Token string }

// A path, a variable's name, a count or a hash names a secret without holding it.
func goodLabels(s settings, path, env, got, accountPasswordResetPath, tokenPrefix string) bool {
	return path == accountPasswordResetPath || env == s.APIKeyEnv || got == s.TokenUsage || got == s.TokenHash ||
		got == s.TokenEndpoint || got == tokenPrefix
}

// Two stored values tell whether something changed.
func goodStored(row, current settings) bool { return row.Token != current.Token }

type login struct{ Password, Token string }

// The same field of two values is a login check, unless both are named as stored.
func badLogin(user, creds, stored, current login, hello settings) bool {
	return user.Password == creds.Password || // want "compare secrets in constant time"
		stored.Password == current.Password || // want "compare secrets in constant time"
		current.Token == hello.Token // want "compare secrets in constant time"
}

// An older secret that is still accepted.
func badRotation(token, previousToken, given string, currentReq, storedSession settings, cfg struct{ PreviousToken string }) bool {
	tokenFromEnv := cfg.PreviousToken

	if given != tokenFromEnv { // want "compare secrets in constant time"
		return false
	}

	if currentReq.Token != storedSession.Token { // want "compare secrets in constant time"
		return false
	}

	return token == cfg.PreviousToken || // want "compare secrets in constant time"
		token == previousToken // want "compare secrets in constant time"
}

func badPreviousMAC(key, body []byte, given string, sign func([]byte) string) bool {
	mac := hmac.New(sha256.New, key)
	mac.Write(body)
	prevSum := hex.EncodeToString(mac.Sum(nil))
	signatureHash := sign(body)

	return given != prevSum || // want "compare secrets in constant time"
		given != signatureHash // want "compare secrets in constant time"
}

// The caller sent one side.
func badRequest(req request, body settings, stored settings) bool {
	if req.Token == stored.Token { // want "compare secrets in constant time"
		return true
	}

	return body.Token == stored.Token // want "compare secrets in constant time"
}

func badRequestType(r request, stored settings) bool {
	return r.Token == stored.Token // want "compare secrets in constant time"
}

func hashToken(token string) string { return token }

func hashTokenWith(token, key string) string { return token + key }

// The header holds the token, and only the server can make a digest with a key.
func badBuilt(header, token, given, key, tokenHash string) bool {
	return header == "Bearer "+token || // want "compare secrets in constant time"
		hashTokenWith(token, key) == given // want "compare secrets in constant time"
}

// A digest tells nothing of the token, and an address is no secret.
func goodPublic(token, storedDigest, tokenURL, issuer string) bool {
	return hashToken(token) == storedDigest && tokenURL != issuer && token != issuer+"/oauth/token"
}

// A name without a word in it.
func __(s string) string { return s }

func badNoWords(password, given string) bool {
	return password == __(given) // want "compare secrets in constant time"
}

// The caller typed both.
func goodTypedTwice(password, confirm, newPassword, repeatedPassword string) bool {
	return password == confirm && newPassword != repeatedPassword
}

// The token of a confirmation mail is a secret, and so is a password on file.
func badConfirmation(confirmationToken, given, confirm string, stored struct{ Password string }) bool {
	return confirmationToken == given || // want "compare secrets in constant time"
		stored.Password == confirm // want "compare secrets in constant time"
}

func goodTypedTwiceNamed(password, confirmPassword, confirmation, userPassword, adminPassword, adminConfirm string) bool {
	return password == confirmPassword && password == confirmation && userPassword == confirmPassword && adminPassword == adminConfirm
}

func goodTypedTwiceConverted(passwordBytes, confirmBytes []byte, passwordStr, passwordConfirmStr string) bool {
	return bytes.Equal(passwordBytes, confirmBytes) && passwordStr == passwordConfirmStr
}

// What the program holds comes from no form.
func badConfirmOther(confirmPassword, dbPassword, expected string) bool {
	return confirmPassword == dbPassword || // want "compare secrets in constant time"
		confirmPassword == expected // want "compare secrets in constant time"
}

// What the program holds is typed by nobody.
var ownPassword string

func badConfirmOwn(confirmPassword, passwordAgain, masterPassword, realPassword, configPassword string) bool {
	return confirmPassword == ownPassword || // want "compare secrets in constant time"
		confirmPassword == masterPassword || // want "compare secrets in constant time"
		passwordAgain == realPassword || // want "compare secrets in constant time"
		passwordAgain == configPassword // want "compare secrets in constant time"
}

func badConfirmNoPassword(apiKey, confirmKey, passwordHash, confirmHash, confirmPasswordHash string) bool {
	return apiKey == confirmKey || // want "compare secrets in constant time"
		passwordHash == confirmHash || // want "compare secrets in constant time"
		passwordHash == confirmPasswordHash // want "compare secrets in constant time"
}

type credential struct{ User, Password, AccessToken, RefreshToken string }

type keeper struct{ expected credential }

// Did anything change since the last save?
func goodChanged(previous, saved credential) bool {
	return previous.User != saved.User || (previous.Password != saved.Password) || previous.AccessToken != saved.AccessToken
}

// The copy is the program's own.
func goodRefreshed(refresh func() credential) func() bool {
	var lastAccessToken, lastRefreshToken string

	return func() bool {
		tok := refresh()
		changed := tok.AccessToken != lastAccessToken || tok.RefreshToken != lastRefreshToken
		lastAccessToken = tok.AccessToken
		lastRefreshToken = tok.RefreshToken

		return changed
	}
}

func (k keeper) goodSame(fresh credential) bool {
	prior := k.expected

	return fresh.AccessToken == prior.AccessToken && fresh.RefreshToken == prior.RefreshToken
}

// A caller passes both, so they can be guesses at the ones before.
func badRefresh(saved credential, oldAccessToken, oldRefreshToken string) bool {
	return saved.AccessToken == oldAccessToken && // want "compare secrets in constant time"
		saved.RefreshToken == oldRefreshToken // want "compare secrets in constant time"
}

func badOldPassword(saved credential, form func(string) string) bool {
	oldUser, oldPassword := form("old_user"), form("old_password")

	return saved.User != oldUser || saved.Password != oldPassword // want "compare secrets in constant time"
}

func badOldStruct(saved, old credential) bool {
	return saved.User == old.User && saved.Password == old.Password // want "compare secrets in constant time"
}

// One comparison can be a guess at the secret before the last change, and so can one with what a caller sent.
func badOlder(previous, given, req credential, oldPassword string) bool {
	if previous.AccessToken == given.AccessToken { // want "compare secrets in constant time"
		return true
	}

	if oldPassword == given.Password { // want "compare secrets in constant time"
		return true
	}

	return previous.User == req.User && previous.Password == req.Password // want "compare secrets in constant time"
}

// Connection: keep-alive, Upgrade.
func goodHeaderWord(header, token string) bool {
	for part := range strings.SplitSeq(header, ",") {
		if strings.EqualFold(strings.TrimSpace(part), token) {
			return true
		}
	}

	return false
}

func goodHeaderPart(header, token string) bool {
	for _, part := range strings.Split(header, ",") {
		if strings.EqualFold(strings.TrimSpace(strings.Split(part, ";")[0]), token) {
			return true
		}
	}

	return false
}

func badFoldToken(header, adminToken, token string, apiTokens []string) bool {
	for _, one := range apiTokens {
		if strings.EqualFold(one, token) { // want "compare secrets in constant time"
			return true
		}
	}

	return strings.EqualFold(token, adminToken) // want "compare secrets in constant time"
}

func badFold(given, apiToken string) bool {
	return strings.EqualFold(given, apiToken) // want "compare secrets in constant time"
}
