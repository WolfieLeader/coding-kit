package a

import (
	"net/http"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/oauth2"
)

// The check stands in the other branch, so this token was never checked.
func otherBranch(raw string, skip bool, key jwt.Keyfunc) (*jwt.Token, error) {
	if skip {
		token, _, err := jwt.NewParser().ParseUnverified(raw, jwt.MapClaims{}) // want `ParseUnverified reads the token and checks nothing`

		return token, err
	}

	return jwt.Parse(raw, key, checks...)
}

func elseBranch(raw string, skip bool, key jwt.Keyfunc) (token *jwt.Token, err error) {
	if skip {
		token, _, err = jwt.NewParser().ParseUnverified(raw, jwt.MapClaims{}) // want `ParseUnverified reads the token and checks nothing`
	} else {
		token, err = jwt.Parse(raw, key, checks...)
	}

	return token, err
}

// Valid of an OAuth token says that it has not ended, and nothing of the JSON Web Token.
func validOfAnother(raw string, key jwt.Keyfunc, access *oauth2.Token) jwt.Claims {
	token, _ := jwt.Parse(raw, key, checks...) // want `Parse says with its error that the signature is wrong`
	if !access.Valid() {
		return nil
	}

	return token.Claims
}

// One of the two values comes from the request.
func mixedSource(r *http.Request, answer *oauth2.Token) (jwt.MapClaims, error) {
	idToken, ok := answer.Extra("id_token").(string)
	if !ok {
		idToken = r.FormValue("id_token")
	}

	claims := jwt.MapClaims{}
	_, _, err := jwt.NewParser().ParseUnverified(idToken, claims) // want `ParseUnverified reads the token and checks nothing`

	return claims, err
}

// So does what the caller gives.
func callerFirst(idToken string, answer *oauth2.Token) (jwt.MapClaims, error) {
	if idToken == "" {
		idToken, _ = answer.Extra("id_token").(string)
	}

	claims := jwt.MapClaims{}
	_, _, err := jwt.NewParser().ParseUnverified(idToken, claims) // want `ParseUnverified reads the token and checks nothing`

	return claims, err
}

// Each value comes from the provider, or is empty.
func startsEmpty(answer *oauth2.Token, isNew bool) (jwt.MapClaims, error) {
	var idToken string
	if isNew {
		idToken, _ = answer.Extra("id_token").(string)
	} else {
		idToken = ""
	}

	claims := jwt.MapClaims{}
	_, _, err := jwt.NewParser().ParseUnverified(idToken, claims)

	return claims, err
}

func onlyEmpty() (jwt.MapClaims, error) {
	idToken := ""
	claims := jwt.MapClaims{}
	_, _, err := jwt.NewParser().ParseUnverified(idToken, claims) // want `ParseUnverified reads the token and checks nothing`

	return claims, err
}

// The caller's claims may say when it ends.
func copied(id string, key []byte, extra map[string]any) (string, error) {
	c := jwt.MapClaims{"sub": id}
	for k, v := range extra {
		c[k] = v
	}
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, c)

	token := jwt.New(jwt.SigningMethodHS256)
	mine, _ := token.Claims.(jwt.MapClaims)
	for k, v := range extra {
		mine[k] = v
	}

	return token.SignedString(key)
}

func countsElsewhere(id string, key []byte, seen map[string]int) (string, error) {
	c := jwt.MapClaims{"sub": id}
	seen[id]++
	seen[id] = 1
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, c) // want `this token has no end`

	token := jwt.New(jwt.SigningMethodHS256) // want `this token has no end`
	seen[id] = 2

	return token.SignedString(key)
}

// The end of something else is not the end of this token.
func endsElsewhere(id string, key []byte, cache map[string]any, session *claims) (string, error) {
	token := jwt.New(jwt.SigningMethodHS256) // want `this token has no end`
	cache[id] = 1
	cache["exp"] = 2
	session.ExpiresAt = jwt.NewNumericDate(time.Now())

	return token.SignedString(key)
}

func endsHere(key []byte, at time.Time) (string, string) {
	byName := jwt.New(jwt.SigningMethodHS256)
	mine, _ := byName.Claims.(jwt.MapClaims)
	mine["exp"] = at.Unix()
	first, _ := byName.SignedString(key)

	atOnce := jwt.New(jwt.SigningMethodHS256)
	atOnce.Claims.(jwt.MapClaims)["exp"] = at.Unix()
	second, _ := atOnce.SignedString(key)

	return first, second
}

func (c *claims) setExpiry(ttl time.Duration) {
	c.ExpiresAt = jwt.NewNumericDate(time.Now().Add(ttl))
}

func (c claims) isAdmin() bool { return c.Role == "admin" }

func ownMethod(id string, ttl time.Duration) {
	c := &claims{Role: id}
	c.setExpiry(ttl)
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, c)

	other := claims{Role: id}
	other.setExpiry(ttl)
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, other)

	// These can't change the claims.
	read := &claims{Role: id}
	_, _ = read.GetSubject()
	_ = read.isAdmin()
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, read) // want `this token has no end`

	mine := jwt.MapClaims{"sub": id}
	_, _ = mine.GetSubject()
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, mine) // want `this token has no end`
}
