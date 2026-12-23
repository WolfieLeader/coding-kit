package a

import (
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
	token, _ := jwt.Parse(raw, key) // want `Parse says with its error that the signature is wrong, and nobody reads it`

	return token.Claims
}

func claimsKept(raw string, key jwt.Keyfunc) jwt.RegisteredClaims {
	var claims jwt.RegisteredClaims
	_, _ = jwt.ParseWithClaims(raw, &claims, key) // want `ParseWithClaims says with its error`

	return claims
}

func asksValid(raw string, key jwt.Keyfunc) jwt.Claims {
	token, _ := jwt.Parse(raw, key)
	if token == nil || !token.Valid {
		return nil
	}

	return token.Claims
}
