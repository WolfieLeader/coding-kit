// Package cases holds forms that a first version of the rule missed, or reported though they are right.
package cases

import (
	"database/sql"
	"errors"
	"maps"
	"strings"
	"time"

	josejwt "github.com/go-jose/go-jose/v4/jwt"
	jwt4 "github.com/golang-jwt/jwt/v4"
	"github.com/golang-jwt/jwt/v5"
)

// checks are the options of the calls that are about something else.
var checks []jwt.ParserOption

type claims struct {
	UserID string
	jwt.RegisteredClaims
}

type claims4 struct {
	UserID string
	jwt4.StandardClaims
}

type baseClaims struct{ jwt.RegisteredClaims }

type nested struct {
	baseClaims
	Role string
}

type dbUser struct{ Email sql.NullString }

func end() *jwt.NumericDate { return jwt.NewNumericDate(time.Now().Add(time.Hour)) }

func open(raw string) any {
	t, _, _ := jwt.NewParser().ParseUnverified(raw, jwt.MapClaims{}) // want `ParseUnverified reads the token and checks not`
	return t.Claims
}

func validateTokenFormat(raw string) error {
	if strings.Count(raw, ".") != 2 {
		return errors.New("x")
	}
	return nil
}

func openFormatcheck(raw string) any {
	if err := validateTokenFormat(raw); err != nil {
		return nil
	}
	t, _, _ := jwt.NewParser().ParseUnverified(raw, jwt.MapClaims{}) // want `ParseUnverified reads the token and checks not`
	return t.Claims
}

func openFallback(raw string, key jwt.Keyfunc) any {
	t, err := jwt.Parse(raw, key, checks...)
	if err != nil {
		t, _, _ = jwt.NewParser().ParseUnverified(raw, jwt.MapClaims{}) // want `ParseUnverified reads the token and checks not`
	}
	return t.Claims
}

func dropped(raw string, key jwt.Keyfunc) any {
	t, _ := jwt.Parse(raw, key, checks...) // want `Parse says with its error that the signature i`
	return t.Claims
}

func droppedOtherValid(raw string, key jwt.Keyfunc, u dbUser) any {
	t, _ := jwt.Parse(raw, key, checks...) // want `Parse says with its error that the signature i`
	if !u.Email.Valid {
		return nil
	}
	return t.Claims
}

func droppedParserMethod(raw string, key jwt.Keyfunc) any {
	c := &claims{}
	p := jwt.NewParser()
	_, _ = p.ParseWithClaims(raw, c, key) // want `ParseWithClaims says with its error that the s`
	return c.UserID
}

func droppedStmt(raw string, key jwt.Keyfunc) any {
	c := &claims{}
	jwt.ParseWithClaims(raw, c, key, checks...) // want `ParseWithClaims says with its error that the s`
	return c.UserID
}

func joseDropped(t *josejwt.JSONWebToken, key any) string {
	var c josejwt.Claims
	_ = t.Claims(key, &c) // want `Claims says with its error that the signature `
	return c.Subject
}

func joseUnsafe(t *josejwt.JSONWebToken) string {
	var c josejwt.Claims
	t.UnsafeClaimsWithoutVerification(&c)
	return c.Subject
}

func noend(id string, key []byte) (string, error) {
	return jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"sub": id}).SignedString(key) // want `this token has no end, so a stolen one works f`
}

func noendStruct(id string) any { return jwt.NewWithClaims(jwt.SigningMethodHS256, claims{UserID: id}) } // want `this token has no end, so a stolen one works f`

func jwtNew(id string, key []byte) (string, error) {
	t := jwt.New(jwt.SigningMethodHS256) // want `this token has no end, so a stolen one works f`
	c := t.Claims.(jwt.MapClaims)
	c["sub"] = id
	return t.SignedString(key)
}

func v4Standardclaims(id string) any {
	return jwt4.NewWithClaims(jwt4.SigningMethodHS256, claims4{UserID: id, StandardClaims: jwt4.StandardClaims{ExpiresAt: time.Now().Add(time.Hour).Unix()}})
}

func registeredLater(id string) any {
	c := claims{UserID: id}
	c.RegisteredClaims = jwt.RegisteredClaims{ExpiresAt: end()}
	return jwt.NewWithClaims(jwt.SigningMethodHS256, c)
}

func stamp(c jwt.MapClaims) { c["exp"] = 1 }

func stamped(id string) any {
	c := jwt.MapClaims{"sub": id}
	stamp(c)
	return jwt.NewWithClaims(jwt.SigningMethodHS256, c)
}

func mapsCopy(id string, std jwt.MapClaims) any {
	c := jwt.MapClaims{"sub": id}
	maps.Copy(c, std)
	return jwt.NewWithClaims(jwt.SigningMethodHS256, c)
}

func kidLookup(raw string, key jwt.Keyfunc) (any, error) {
	if _, _, err := jwt.NewParser().ParseUnverified(raw, &claims{}); err != nil {
		return nil, err
	}
	return jwt.Parse(raw, key, checks...)
}

func noendV4(id string) any { return jwt4.NewWithClaims(jwt4.SigningMethodHS256, claims4{UserID: id}) } // want `this token has no end, so a stolen one works f`

func noendPositional(id string) any {
	return jwt.NewWithClaims(jwt.SigningMethodHS256, claims{id, jwt.RegisteredClaims{}}) // want `this token has no end, so a stolen one works f`
}

func errCheckedVar(raw string, key jwt.Keyfunc) any {
	t, err := jwt.Parse(raw, key, checks...)
	if err != nil || !t.Valid {
		return nil
	}
	return t.Claims
}
