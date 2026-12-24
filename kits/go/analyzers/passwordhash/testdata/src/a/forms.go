package a

import "crypto/sha256"

func fastLater(pass, pw string) {
	data := []byte(pass)
	_ = sha256.Sum256(data)       // want `this hash is made to be fast`
	_ = sha256.Sum256([]byte(pw)) // want `this hash is made to be fast`
}

func other(bypass, body string) {
	data := []byte(body)
	_ = sha256.Sum256(data)
	_ = sha256.Sum256([]byte(bypass))
}
