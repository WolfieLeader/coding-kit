package a

import (
	"crypto/sha256"
	"crypto/sha512"
	"crypto/subtle"
	"encoding/base64"
	"fmt"
	"io"

	"golang.org/x/crypto/bcrypt"
)

type form struct{ UserPassword, Name, PasswordHint string }

func fast(password, salt string, f form) {
	_ = sha256.Sum256([]byte(password))                            // want `this hash is made to be fast`
	_ = sha512.Sum512([]byte(salt + f.UserPassword))               // want `this hash is made to be fast`
	_ = sha256.Sum256(append([]byte(salt), password...))           // want `this hash is made to be fast`
	_ = sha256.Sum256([]byte(fmt.Sprintf("%s%s", salt, password))) // want `this hash is made to be fast`

	h := sha256.New()
	h.Write([]byte(password))               // want `this hash is made to be fast`
	_, _ = io.WriteString(h, password)      // want `this hash is made to be fast`
	fmt.Fprintf(h, "%s:%s", salt, password) // want `this hash is made to be fast`
}

func right(password, token string, f form, w io.Writer) {
	_ = sha256.Sum256([]byte(token))
	_ = sha256.Sum256([]byte(f.Name + f.PasswordHint))
	_ = sha256.Sum256([]byte(fmt.Sprint(len(password))))
	_, _ = io.WriteString(w, password)
}

func longPassword(password string) ([]byte, error) {
	sum := sha256.Sum256([]byte(password))
	return bcrypt.GenerateFromPassword([]byte(base64.StdEncoding.EncodeToString(sum[:])), bcrypt.DefaultCost)
}

func basicAuth(password, wantPassword string) bool {
	given, want := sha256.Sum256([]byte(password)), sha256.Sum256([]byte(wantPassword))
	if subtle.ConstantTimeCompare(given[:], want[:]) != 1 {
		fmt.Println("wrong password")
		return false
	}

	return true
}

func storedAsHashed(password string, hashed []byte) bool {
	given := sha256.Sum256([]byte(password)) // want `this hash is made to be fast`

	return subtle.ConstantTimeCompare(given[:], hashed) == 1
}
