# passwordhash

Hash a password with a slow hash: Argon2id or bcrypt.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Always

## Why

SHA-256 is made to be fast. When a table of passwords leaks, one graphics card tries billions of guesses a second against it, and most passwords are found within days. Argon2id and bcrypt are slow on purpose, and take their salt with them.

## ❌ Bad

```go
import (
	"crypto/sha256"
	"encoding/hex"
)

func hash(password, salt string) string {
	sum := sha256.Sum256([]byte(salt + password))

	return hex.EncodeToString(sum[:])
}
```

## ✅ Good

```go
import "golang.org/x/crypto/bcrypt"

func hash(password string) ([]byte, error) {
	return bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
}
```

```go
import "crypto/sha256"

// A token is long and random, so nobody can guess it, and a fast hash is right.
func hashToken(token string) [32]byte {
	return sha256.Sum256([]byte(token))
}
```

## Details

A password that goes into SHA-2, SHA-3 or BLAKE2, also as an HMAC, through a variable, `append`, `fmt.Sprintf`, `h.Write` or `io.WriteString`. A password is a name that ends in the word: `password`, `userPassword`, `passwordBytes`, `passwd`, `pw`, `GetPassword()`, or a form field such as `r.FormValue("password")`. `gosec` reports MD5 and SHA-1 wherever they stand (G401).

Two uses are right and pass: a sum that goes on into bcrypt, Argon2, scrypt or PBKDF2, because bcrypt reads only 72 bytes, and two sums that are compared with each other, so that both have one length. A password of the program itself passes too (`dbPassword`, `redisPassword`): it stands in the config, not in a table.
