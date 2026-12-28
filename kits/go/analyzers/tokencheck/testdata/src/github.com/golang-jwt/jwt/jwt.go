// Package jwt is a stub of version 3 of github.com/golang-jwt/jwt, whose Parse takes no options.
package jwt

type (
	Token   struct{}
	Keyfunc func(*Token) (any, error)
)

func Parse(token string, key Keyfunc) (*Token, error) { return nil, nil }
