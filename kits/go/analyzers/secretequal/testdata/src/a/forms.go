package a

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"hash"
	"net/http"
)

type session struct{ Token, Refresh string }

func current() session  { return session{} }
func received() session { return session{} }

func badSprintf(r *http.Request, cfg config) bool {
	return r.Header.Get("Authorization") == fmt.Sprintf("Bearer %s", cfg.APIKey) // want "compare secrets in constant time"
}

func badHeld(r *http.Request, cfg config) bool {
	want := "Bearer " + cfg.APIKey

	return r.Header.Get("Authorization") == want // want "compare secrets in constant time"
}

func badCalls(got session) bool {
	return current().Token == got.Token // want "compare secrets in constant time"
}

func goodSums(sums []hash.Hash, given string) bool {
	return string(sums[0].Sum(nil)) == given
}

// The same field of two values of one type tells whether something changed.
func asked(last, tok session, isNew bool) bool {
	return (tok.Token != last.Token) == isNew
}

type cluster struct{ cfg session }

type loginRequest struct{ Token string }

func changed(c, updated *cluster, a, b loginRequest, given, received session) bool {
	return c.cfg.Token != updated.cfg.Token ||
		a.Token != b.Token || // want "compare secrets in constant time"
		given.Token != c.cfg.Token || // want "compare secrets in constant time"
		c.cfg.Token != received.Token // want "compare secrets in constant time"
}

func badNested(key, body []byte, got string) bool {
	mac := hmac.New(sha256.New, key)
	mac.Write(body)
	expected := "sha256=" + string([]byte(hex.EncodeToString(mac.Sum(nil))))

	return expected == got // want "compare secrets in constant time"
}
