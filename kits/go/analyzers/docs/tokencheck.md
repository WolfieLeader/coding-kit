# tokencheck

Check a token before you believe it, and give it an end when you sign it.

**Severity:** 🔴 Critical · **Stack:** Security · **Runs:** Always

## Why

The middle part of a JSON Web Token is plain text that anyone can write. Only the signature says that you wrote it, so a token that is read without its check makes everyone an admin who says so. And a token with no end works forever for whoever steals it.

A good signature says who made the token, and not for whom. A sign-in provider signs the tokens of every app with the same key, so without a check of the issuer and the audience, a token from another app signs in to yours.

## ❌ Bad

```go
import "github.com/golang-jwt/jwt/v5"

func subject(raw string) (string, error) {
	token, _, err := jwt.NewParser().ParseUnverified(raw, jwt.MapClaims{})
	if err != nil {
		return "", err
	}

	return token.Claims.GetSubject()
}
```

```go
import "github.com/golang-jwt/jwt/v5"

func sign(id string, key []byte) (string, error) {
	return jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"sub": id}).SignedString(key)
}
```

```go
import "github.com/golang-jwt/jwt/v5"

func subject(raw string, key jwt.Keyfunc) (string, error) {
	token, err := jwt.Parse(raw, key)
	if err != nil {
		return "", err
	}

	return token.Claims.GetSubject()
}
```

## ✅ Good

```go
import "github.com/golang-jwt/jwt/v5"

func subject(raw string, key jwt.Keyfunc) (string, error) {
	token, err := jwt.Parse(raw, key,
		jwt.WithValidMethods([]string{"RS256"}),
		jwt.WithIssuer("https://accounts.example.com"),
		jwt.WithAudience("orders"),
	)
	if err != nil {
		return "", err
	}

	return token.Claims.GetSubject()
}
```

```go
import (
	"time"

	"github.com/golang-jwt/jwt/v5"
)

func sign(id string, key []byte) (string, error) {
	end := jwt.NewNumericDate(time.Now().Add(15 * time.Minute))

	return jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.RegisteredClaims{Subject: id, ExpiresAt: end}).SignedString(key)
}
```

## Details

**No signature.** `ParseUnverified` of `golang-jwt/jwt`, and `UnsafeClaimsWithoutVerification` and `UnsafePayloadWithoutVerification` of `go-jose`. These pass: a function that reads a token this way to pick the key and then parses the same token with it, an `id_token` that `golang.org/x/oauth2` just got from the provider itself, and a function with `Unverified` in its name, which leaves the question to its caller. Reading it this way after the check failed is reported: a forged token is what fails.

**An error that nobody reads.** `Parse` and `ParseWithClaims` say with their error that the signature is wrong, and fill in the claims all the same. So `token, _ := jwt.Parse(raw, key)` takes any token, unless the function asks `token.Valid`. The same for `Claims(key, …)` of `go-jose`.

**A token from anyone.** `Parse` and `ParseWithClaims` of `golang-jwt/jwt`, also on a `NewParser`, without one of these:

| Missing | Passes when |
| --- | --- |
| `WithValidMethods` | the key's function looks at `token.Method` or at `alg` in the header |
| `WithIssuer` | the function reads the issuer itself, also to choose the key |
| `WithAudience` | the function reads the audience itself |

A token signed with a secret of your own (`HS256`) needs only the first one, because only you can make it. Claims with a method `Validate`, and claims or a token that go to a function such as `validateClaims`, may be checked there, so only the first one is asked. Version 4 has only that option, and version 3 has none. Options and parsers that come from somewhere else pass.

**No end.** `NewWithClaims` with claims that are written in the code and have no `exp`, also in a struct that embeds `RegisteredClaims` or the `StandardClaims` of version 4, and `jwt.New` in a function that never sets one. Claims that another function makes or gets, or that get their end later, pass.
