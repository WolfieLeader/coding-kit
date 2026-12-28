package a

import (
	"time"

	jose "github.com/go-jose/go-jose/v4/jwt"
	"github.com/golang-jwt/jwt/v5"
)

// checks are the options of the calls that are about something else.
var checks []jwt.ParserOption

type claims struct {
	jwt.RegisteredClaims
	Role string
}

func role(token string) (string, error) {
	parsed, _, err := jwt.NewParser().ParseUnverified(token, jwt.MapClaims{}) // want `ParseUnverified reads the token and checks nothing`
	if err != nil {
		return "", err
	}

	return parsed.Claims.GetSubject()
}

func otherToken(first, second string, key jwt.Keyfunc) {
	_, _ = jwt.Parse(first, key, checks...)
	_, _, _ = jwt.NewParser().ParseUnverified(second, jwt.MapClaims{}) // want `ParseUnverified reads the token`
}

func pickKey(token string, keys map[string]jwt.Keyfunc) (*jwt.Token, error) {
	parsed, _, err := jwt.NewParser().ParseUnverified(token, jwt.MapClaims{})
	if err != nil {
		return nil, err
	}

	issuer, err := parsed.Claims.GetSubject()
	if err != nil {
		return nil, err
	}

	return jwt.ParseWithClaims(token, jwt.MapClaims{}, keys[issuer], checks...)
}

func endless(id string) {
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"sub": id})                                    // want `this token has no end`
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.RegisteredClaims{Subject: id})                           // want `this token has no end`
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, &claims{Role: "admin"})                                      // want `this token has no end`
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, claims{RegisteredClaims: jwt.RegisteredClaims{Subject: id}}) // want `this token has no end`

	mine := jwt.MapClaims{"sub": id}
	mine["role"] = "admin"
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, mine) // want `this token has no end`
}

func ends(id string, given jwt.MapClaims, at time.Time) {
	end := jwt.NewNumericDate(at)
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"sub": id, "exp": end})
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.RegisteredClaims{Subject: id, ExpiresAt: end})
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, claims{RegisteredClaims: jwt.RegisteredClaims{ExpiresAt: end}})
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, given)
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, registered(id))

	later := jwt.MapClaims{"sub": id}
	later["exp"] = end
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, later)

	filled := &claims{Role: "admin"}
	filled.ExpiresAt = end
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, filled)

	base := jwt.RegisteredClaims{Subject: id}
	if !at.IsZero() {
		base.ExpiresAt = end
	}
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, &claims{RegisteredClaims: base})
}

func registered(id string) jwt.RegisteredClaims { return jwt.RegisteredClaims{Subject: id} }

func issuer(raw string, keys map[string]any) (jose.Claims, error) {
	token, err := jose.ParseSigned(raw)
	if err != nil {
		return jose.Claims{}, err
	}

	var unread, claims jose.Claims
	if err := token.UnsafeClaimsWithoutVerification(&unread); err != nil {
		return claims, err
	}

	return claims, token.Claims(keys[unread.Issuer], &claims)
}

func guessed(raw string) (jose.Claims, error) {
	var claims jose.Claims

	token, err := jose.ParseSigned(raw)
	if err != nil {
		return claims, err
	}

	return claims, token.UnsafeClaimsWithoutVerification(&claims) // want `UnsafeClaimsWithoutVerification reads the token and checks nothing`
}
