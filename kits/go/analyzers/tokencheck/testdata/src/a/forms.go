package a

import (
	"encoding/json"
	"errors"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/oauth2"
)

// It comes straight from the provider, over TLS.
func fromProvider(answer *oauth2.Token) (jwt.MapClaims, error) {
	idToken, _ := answer.Extra("id_token").(string)
	claims := jwt.MapClaims{}
	_, _, err := jwt.NewParser().ParseUnverified(idToken, claims)

	return claims, err
}

// The name leaves the question to the caller.
func parseUnverifiedToken(token string) (jwt.MapClaims, error) {
	claims := jwt.MapClaims{}
	_, _, err := jwt.NewParser().ParseUnverified(token, claims)

	return claims, err
}

// Parse returns the claims also when the signature is wrong.
func errorDropped(raw string, key jwt.Keyfunc) jwt.Claims {
	token, _ := jwt.Parse(raw, key, checks...) // want `Parse says with its error that the signature is wrong, and nobody reads it`

	return token.Claims
}

func claimsKept(raw string, key jwt.Keyfunc) jwt.RegisteredClaims {
	var claims jwt.RegisteredClaims
	_, _ = jwt.ParseWithClaims(raw, &claims, key, checks...) // want `ParseWithClaims says with its error`

	return claims
}

func asksValid(raw string, key jwt.Keyfunc) jwt.Claims {
	token, _ := jwt.Parse(raw, key, checks...)
	if token == nil || !token.Valid {
		return nil
	}

	return token.Claims
}

func verify(token string) error { return nil }

// Another function has checked it.
func checkedElsewhere(token string) (jwt.MapClaims, error) {
	if err := verify(token); err != nil {
		return nil, err
	}

	claims := jwt.MapClaims{}
	_, _, err := jwt.NewParser().ParseUnverified(token, claims)

	return claims, err
}

// These claims have no field for the end, so their own methods say when it is.
type session struct {
	jwt.MapClaims
	Role string
}

func setEnd(token *jwt.Token) { token.Claims = later }

var later jwt.Claims

func endsLater(id string, key []byte, all jwt.Claims) (string, error) {
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, session{Role: id})

	given := jwt.New(jwt.SigningMethodHS256)
	setEnd(given)
	_, _ = given.SignedString(key)

	filled := &claims{Role: id}
	fill(filled)
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, filled)

	part := claims{Role: id}
	fill(&part.RegisteredClaims)
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, part)

	return "", nil
}

func fill(claims any) { _ = json.Unmarshal(nil, claims) }

func claimsSetLater(key []byte, all jwt.Claims) (string, error) {
	token := jwt.New(jwt.SigningMethodHS256)
	token.Claims = all

	return token.SignedString(key)
}

func fillsAnother(id string, others []any) {
	mine := &claims{Role: id}
	fill(others[0])
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, mine) // want `this token has no end`
}

// A pointer to the claims is the claims.
func byAddress(id string, at time.Time, body []byte) {
	c := claims{Role: id}
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, &c) // want `this token has no end`

	mine := jwt.MapClaims{"sub": id}
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, (&mine)) // want `this token has no end`

	ends := claims{Role: id}
	ends.ExpiresAt = jwt.NewNumericDate(at)
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, &ends)

	filled := claims{Role: id}
	_ = json.Unmarshal(body, &filled)
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, &filled)

	var given claims
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, &given)
}

func twoErrors() (error, error) { return nil, nil }

// One call fills both arguments of errors.Is, and the token is checked below.
func peek(raw string, key jwt.Keyfunc) error {
	if errors.Is(twoErrors()) {
		_, _, _ = jwt.NewParser().ParseUnverified(raw, jwt.MapClaims{})
	}

	_, err := jwt.Parse(raw, key, checks...)

	return err
}
