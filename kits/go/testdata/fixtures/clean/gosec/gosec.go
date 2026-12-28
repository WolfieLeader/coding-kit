// Package gosec holds what gosec reports although it is right, with the reasons that decisions.yaml gives.
// nolintlint reports a reason that is not needed any more: remove it there too.
package gosec

import (
	"crypto/aes"
	"crypto/cipher"
	"errors"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
)

var errOutside = errors.New("the name leads out of the folder")

// Seal puts a random nonce before the text that it encrypts.
func Seal(key, text []byte) ([]byte, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}

	gcm, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, err
	}

	return gcm.Seal(nil, nil, text, nil), nil //nolint:gosec // G407: NewGCMWithRandomNonce makes the nonce, and takes nil.
}

// Read returns a file of the folder that the request names.
func Read(r *http.Request) ([]byte, error) {
	name := r.URL.Query().Get("name")
	if !filepath.IsLocal(name) {
		return nil, errOutside
	}

	return os.ReadFile(filepath.Join("files", name)) //nolint:gosec // G703: filepath.IsLocal refused a name that leaves the folder.
}

// Next sends the visitor on to one of the hosts that it gets.
func Next(w http.ResponseWriter, r *http.Request, hosts []string) {
	to, err := url.Parse(r.URL.Query().Get("next"))
	if err != nil || to.Scheme != "https" || !slices.Contains(hosts, to.Host) {
		http.Error(w, "unknown address", http.StatusBadRequest)

		return
	}

	http.Redirect(w, r, to.String(), http.StatusFound) //nolint:gosec // G710: the host is one of ours.
}
