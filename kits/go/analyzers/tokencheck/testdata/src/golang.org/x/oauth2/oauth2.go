// Package oauth2 is a stub of golang.org/x/oauth2.
package oauth2

type Token struct{ AccessToken string }

func (*Token) Extra(key string) any { return nil }

func (*Token) Valid() bool { return false }
