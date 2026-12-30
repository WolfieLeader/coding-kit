package a

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"strings"
)

type typed[T any] struct{ key []byte }

func (s typed[T]) digest(body []byte) []byte {
	mac := hmac.New(sha256.New, s.key)
	mac.Write(body)

	return mac.Sum(nil)
}

func named(body, key []byte) (sig string) {
	mac := hmac.New(sha256.New, key)
	mac.Write(body)
	sig = hex.EncodeToString(mac.Sum(nil))

	return
}

func namedLength(body, key []byte) (n int, sig string) {
	sig = named(body, key)
	n = len(sig)

	return
}

func badShapes(r *http.Request, key []byte) bool {
	got := r.Header.Get("X-Sig")
	mac := hmac.New(sha256.New, key)
	if got == "sha256="+string([]byte(hex.EncodeToString(mac.Sum(nil)))) { // want "compare secrets in constant time"
		return true
	}
	if string([]byte(got)) == string([]byte("sha256="+hex.EncodeToString(mac.Sum(nil)))) { // want "compare secrets in constant time"
		return true
	}
	if got == fmt.Sprintf("sha256=%x", mac.Sum(nil)) || got == fmt.Sprintf("%X", mac.Sum(nil)) { // want "compare secrets in constant time" "compare secrets in constant time"
		return true
	}
	if got == fmt.Sprint(mac.Size()) || got == fmt.Sprintf("%d bytes", mac.Size()) || got == fmt.Sprintf("%T", mac.Sum(nil)) {
		return true
	}

	if got == strings.ToUpper(hex.EncodeToString(mac.Sum(nil))) || strings.ToLower(got) == strings.ToLower(named(nil, key)) { // want "compare secrets in constant time" "compare secrets in constant time"
		return true
	}
	stamp := r.Header.Get("X-Stamp")
	if got == fmt.Sprintf("%s=%x", "sha256", mac.Sum(nil)) || got == fmt.Sprintf("t=%s,v1=%064x", stamp, mac.Sum(nil)) { // want "compare secrets in constant time" "compare secrets in constant time"
		return true
	}
	if got == fmt.Sprintf("%x is 100%%", mac.Sum(nil)) { // want "compare secrets in constant time"
		return true
	}
	signed := fmt.Sprintf("%s.%s", stamp, named(nil, key))
	if got == signed { // want "compare secrets in constant time"
		return true
	}
	if got == fmt.Sprintf("%s=%d", stamp, mac.Size()) || got == fmt.Sprintf("%s:%T", stamp, mac.Sum(nil)) || got == strings.ToUpper(stamp) {
		return true
	}

	return got == string((typed[int]{key}).digest(nil)) // want "compare secrets in constant time"
}

func badSteps(r *http.Request, body, key []byte) bool {
	got := r.Header.Get("X-Sig")
	mac := hmac.New(sha256.New, key)
	raw := mac.Sum(nil)
	expected := hex.EncodeToString(raw)
	if got == expected { // want "compare secrets in constant time"
		return true
	}
	exp := signPayload(body, key)
	want := "sha256=" + exp
	other := want
	if got == want || got == other { // want "compare secrets in constant time" "compare secrets in constant time"
		return true
	}
	if n, _ := namedLength(body, key); got == fmt.Sprintf("%d", n) {
		return true
	}

	return got == named(body, key) // want "compare secrets in constant time"
}

func badExposedInSteps(r *http.Request, held Secret[string], raw Secret[[]byte]) bool {
	got := r.Header.Get("X-Given")
	exposed := held.Expose()
	if got == exposed { // want "compare secrets in constant time"
		return true
	}
	again := exposed
	line := "Bearer " + again
	if got == line { // want "compare secrets in constant time"
		return true
	}
	text := string(raw.Expose())

	return got == text // want "compare secrets in constant time"
}

// A keyed hash that names a row: nobody guesses it.
func rowKey(id string, salt []byte) string {
	mac := hmac.New(sha256.New, salt)
	mac.Write([]byte(id))

	return fmt.Sprintf("%s%x", "row_", mac.Sum(nil))
}

func copiedRowID(id string, salt []byte) string { return rowKey(id, salt) }

func accessKey(user string, key []byte) string {
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(user))

	return hex.EncodeToString(mac.Sum(nil))
}

func findsRow(stored, given, id string, salt []byte) bool {
	old := copiedRowID(id, salt)

	return stored == old || stored == rowKey(id, salt) || given == accessKey(id, salt) // want "compare secrets in constant time"
}
