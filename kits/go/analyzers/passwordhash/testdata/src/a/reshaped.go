package a

import (
	"bytes"
	"crypto/sha256"
	"io"
	"slices"
	"strings"
)

// A password stays one when a call or a pointer brings it in another shape.
func reshaped(password string, typed *string, passwordBytes, salt []byte) {
	pw := typed

	_ = sha256.Sum256([]byte(*pw))                                               // want `this hash is made to be fast`
	_ = sha256.Sum256(passwordBytes[:8])                                         // want `this hash is made to be fast`
	_ = sha256.Sum256(([]byte)(password))                                        // want `this hash is made to be fast`
	_ = sha256.Sum256(slices.Concat(salt, passwordBytes))                        // want `this hash is made to be fast`
	_ = sha256.Sum256(bytes.Join([][]byte{salt, passwordBytes}, nil))            // want `this hash is made to be fast`
	_ = sha256.Sum256([]byte(strings.Join([]string{string(salt), password}, ""))) // want `this hash is made to be fast`
	_ = sha256.Sum256([]byte(strings.ToLower(password)))                         // want `this hash is made to be fast`

	h := sha256.New()
	_, _ = io.Copy(h, strings.NewReader(password)) // want `this hash is made to be fast`
}

// What a slow hash or a cipher made of a password is no password.
func alreadyDone(hashedPassword, encryptedPassword string, salt []byte, body io.Reader) {
	_ = sha256.Sum256([]byte(hashedPassword))
	_ = sha256.Sum256([]byte(encryptedPassword))
	_ = sha256.Sum256(bytes.Join([][]byte{salt, []byte("v1")}, nil))

	h := sha256.New()
	_, _ = io.Copy(h, body)
}
