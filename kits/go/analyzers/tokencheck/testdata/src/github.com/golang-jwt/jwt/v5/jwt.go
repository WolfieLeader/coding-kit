// Package jwt is a stub of github.com/golang-jwt/jwt/v5.
package jwt

import "time"

type (
	Claims           interface{ GetSubject() (string, error) }
	MapClaims        map[string]any
	ClaimStrings     []string
	NumericDate      struct{ time.Time }
	RegisteredClaims struct {
		Issuer    string
		Subject   string
		ExpiresAt *NumericDate
		IssuedAt  *NumericDate
	}
	Token struct {
		Header map[string]any
		Claims Claims
		Valid  bool
	}
	Parser        struct{}
	ParserOption  func(*Parser)
	Keyfunc       func(*Token) (any, error)
	SigningMethod interface{ Alg() string }
)

var SigningMethodHS256 SigningMethod

func (MapClaims) GetSubject() (string, error) { return "", nil }

func (RegisteredClaims) GetSubject() (string, error) { return "", nil }

func NewNumericDate(t time.Time) *NumericDate { return &NumericDate{t} }

func NewWithClaims(method SigningMethod, claims Claims) *Token { return &Token{Claims: claims} }

func New(method SigningMethod) *Token { return &Token{Claims: MapClaims{}} }

func (*Token) SignedString(key any) (string, error) { return "", nil }

func NewParser(options ...ParserOption) *Parser { return &Parser{} }

func (*Parser) ParseUnverified(token string, claims Claims) (*Token, []string, error) {
	return nil, nil, nil
}

func (*Parser) ParseWithClaims(token string, claims Claims, key Keyfunc) (*Token, error) {
	return nil, nil
}

func Parse(token string, key Keyfunc, options ...ParserOption) (*Token, error) { return nil, nil }

func ParseWithClaims(token string, claims Claims, key Keyfunc, options ...ParserOption) (*Token, error) {
	return nil, nil
}
