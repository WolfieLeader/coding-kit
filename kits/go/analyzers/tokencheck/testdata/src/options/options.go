// Package options says, or doesn't, whose tokens it takes, and for whom they are.
package options

import (
	"crypto/rsa"
	"errors"

	jwt3 "github.com/golang-jwt/jwt"
	jwt4 "github.com/golang-jwt/jwt/v4"
	"github.com/golang-jwt/jwt/v5"
)

func none(raw string, key jwt.Keyfunc) (*jwt.Token, error) {
	return jwt.Parse(raw, key) // want `Parse takes a token that was signed with any method, from any issuer and for any audience: pass it jwt.WithValidMethods, jwt.WithIssuer, jwt.WithAudience`
}

func onlyMethods(raw string, key *rsa.PublicKey) (*jwt.Token, error) {
	return jwt.ParseWithClaims(raw, jwt.MapClaims{}, func(*jwt.Token) (any, error) { return key, nil }, // want `ParseWithClaims takes a token from any issuer and for any audience: pass it jwt.WithIssuer, jwt.WithAudience`
		jwt.WithValidMethods([]string{"RS256"}))
}

func noAudience(raw string, key jwt.Keyfunc) (*jwt.Token, error) {
	return jwt.Parse(raw, key, jwt.WithValidMethods([]string{"RS256"}), jwt.WithIssuer("https://example.com")) // want `Parse takes a token for any audience: pass it jwt.WithAudience`
}

func noIssuer(raw string, key jwt.Keyfunc) (*jwt.Token, error) {
	return jwt.Parse(raw, key, jwt.WithValidMethods([]string{"RS256"}), jwt.WithAllAudiences("orders")) // want `Parse takes a token from any issuer: pass it jwt.WithIssuer`
}

func noMethods(raw string, key jwt.Keyfunc) (*jwt.Token, error) {
	return jwt.Parse(raw, key, jwt.WithIssuer("https://example.com"), jwt.WithAudience("orders")) // want `Parse takes a token that was signed with any method: pass it jwt.WithValidMethods`
}

func ofParser(raw string, key jwt.Keyfunc) (*jwt.Token, error) {
	parser := jwt.NewParser(jwt.WithExpirationRequired())
	if _, err := jwt.NewParser().Parse(raw, key); err != nil { // want `signed with any method, from any issuer and for any audience`
		return nil, err
	}

	return parser.ParseWithClaims(raw, jwt.MapClaims{}, key) // want `signed with any method, from any issuer and for any audience`
}

func all(raw string, key jwt.Keyfunc) (*jwt.Token, error) {
	issuer := jwt.WithIssuer("https://example.com")
	if _, err := jwt.NewParser(jwt.WithValidMethods([]string{"RS256"}), issuer, jwt.WithAudience("orders")).Parse(raw, key); err != nil {
		return nil, err
	}

	return jwt.Parse(raw, key, jwt.WithValidMethods([]string{"RS256"}), issuer, jwt.WithAudience("orders"))
}

var (
	pkgParser   = jwt.NewParser(jwt.WithValidMethods([]string{"RS256"}), jwt.WithIssuer("https://example.com"), jwt.WithAudience("orders"))
	pkgIssuer   = jwt.WithIssuer("https://example.com")
	pkgAudience = jwt.WithAudience("orders")
)

func fromPackage(raw string, key jwt.Keyfunc) error {
	if _, err := pkgParser.Parse(raw, key); err != nil {
		return err
	}

	_, err := jwt.Parse(raw, key, methods, pkgIssuer, pkgAudience)

	return err
}

func twoParses(raw, other string, key jwt.Keyfunc) error {
	if _, err := jwt.Parse(raw, key, methods, jwt.WithIssuer("https://example.com"), jwt.WithAudience("orders")); err != nil {
		return err
	}

	_, err := jwt.Parse(other, key, methods) // want `Parse takes a token from any issuer and for any audience: pass it jwt.WithIssuer, jwt.WithAudience`

	return err
}

// The program's own secret signs only the program's own tokens.

func ownSecret(raw string, secret []byte) (*jwt.Token, error) {
	return jwt.Parse(raw, func(*jwt.Token) (any, error) { return secret, nil }) // want `Parse takes a token that was signed with any method: pass it jwt.WithValidMethods`
}

func ownMethod(raw string, key jwt.Keyfunc) (*jwt.Token, error) {
	return jwt.Parse(raw, key, jwt.WithValidMethods([]string{jwt.SigningMethodHS256.Alg()}))
}

func ownName(raw string, key jwt.Keyfunc) (*jwt.Token, error) {
	methods := []string{"HS256", "HS512"}

	return jwt.Parse(raw, key, jwt.WithValidMethods(methods))
}

func ownOrAnother(raw string, key jwt.Keyfunc) (*jwt.Token, error) {
	return jwt.Parse(raw, key, jwt.WithValidMethods([]string{"HS256", "RS256"})) // want `Parse takes a token from any issuer and for any audience`
}

// The key's function can ask for the method.

func asksMethod(raw string, secret []byte) (*jwt.Token, error) {
	return jwt.Parse(raw, func(token *jwt.Token) (any, error) {
		if _, ok := token.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, errors.New("another method")
		}

		return secret, nil
	})
}

func keyFor(token *jwt.Token) (any, error) {
	if token.Header["alg"] != "RS256" {
		return nil, errors.New("another method")
	}

	return &rsa.PublicKey{}, nil
}

func keyOf(secret []byte) jwt.Keyfunc {
	return func(token *jwt.Token) (any, error) {
		if token.Method.Alg() != "HS256" {
			return nil, errors.New("another method")
		}

		return secret, nil
	}
}

func named(raw string, secret []byte) {
	_, _ = jwt.ParseWithClaims(raw, jwt.MapClaims{}, keyFor) // want `ParseWithClaims says with its error`

	if _, err := jwt.Parse(raw, keyFor); err != nil { // want `Parse takes a token from any issuer and for any audience: pass it jwt.WithIssuer, jwt.WithAudience`
		return
	}

	if _, err := jwt.Parse(raw, keyOf(secret)); err != nil {
		return
	}
}

// Code after it can ask for the rest.

var methods = jwt.WithValidMethods([]string{"RS256"})

func readsClaims(raw string, key jwt.Keyfunc) error {
	claims := &jwt.RegisteredClaims{}
	if _, err := jwt.ParseWithClaims(raw, claims, key, methods); err != nil {
		return err
	}

	if claims.Issuer != "https://example.com" || claims.Audience[0] != "orders" {
		return errors.New("not for us")
	}

	return nil
}

func readsMap(raw string, key jwt.Keyfunc) error {
	claims := jwt.MapClaims{}
	if _, err := jwt.ParseWithClaims(raw, claims, key, methods); err != nil {
		return err
	}

	if claims["iss"] != "https://example.com" || claims["aud"] != "orders" {
		return errors.New("not for us")
	}

	return nil
}

func setsClaims(raw string, key jwt.Keyfunc) (jwt.Claims, error) {
	_, err := jwt.Parse(raw, key, methods) // want `Parse takes a token from any issuer and for any audience`

	return jwt.RegisteredClaims{Issuer: "https://example.com", Audience: jwt.ClaimStrings{"orders"}}, err
}

func withValidator(raw string, key jwt.Keyfunc) error {
	claims := jwt.MapClaims{}
	if _, err := jwt.ParseWithClaims(raw, claims, key, methods, jwt.WithAudience("orders")); err != nil {
		return err
	}

	return jwt.NewValidator(jwt.WithIssuer("https://example.com")).Validate(claims)
}

func checkClaims(claims jwt.MapClaims) error { return nil }

func handsOn(raw string, key jwt.Keyfunc) error {
	claims := jwt.MapClaims{}
	if _, err := jwt.ParseWithClaims(raw, claims, key, methods); err != nil {
		return err
	}

	return checkClaims(claims)
}

func validateToken(token *jwt.Token) error { return nil }

func handsTokenOn(raw string, key jwt.Keyfunc) error {
	token, err := jwt.Parse(raw, key, methods)
	if err != nil {
		return err
	}

	return validateToken(token)
}

// ParseWithClaims runs a method Validate of the claims.
type checked struct{ jwt.RegisteredClaims }

func (*checked) Validate() error { return nil }

func ownValidate(raw string, key jwt.Keyfunc) error {
	_, err := jwt.ParseWithClaims(raw, &checked{}, key, methods)

	return err
}

// These options are not in sight.

type verifier struct {
	parser  *jwt.Parser
	options []jwt.ParserOption
	first   jwt.ParserOption
	key     jwt.Keyfunc
}

func (v *verifier) check(raw string) {
	if _, err := v.parser.Parse(raw, v.key); err != nil {
		return
	}

	if _, err := jwt.Parse(raw, v.key, v.options...); err != nil {
		return
	}

	if _, err := jwt.NewParser(v.options...).Parse(raw, v.key); err != nil {
		return
	}

	if _, err := jwt.Parse(raw, v.key, v.first); err != nil {
		return
	}
}

// Version 4 has an option only for the methods, and version 3 has none.
func older(raw string, key jwt4.Keyfunc, oldest jwt3.Keyfunc) error {
	if _, err := jwt4.Parse(raw, key, jwt4.WithValidMethods([]string{"RS256"})); err != nil {
		return err
	}

	if _, err := jwt4.Parse(raw, key); err != nil { // want `Parse takes a token that was signed with any method: pass it jwt.WithValidMethods`
		return err
	}

	_, err := jwt3.Parse(raw, oldest)

	return err
}
