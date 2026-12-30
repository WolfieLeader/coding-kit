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
		Audience  ClaimStrings
		ExpiresAt *NumericDate
		IssuedAt  *NumericDate
	}
	Token struct {
		Method SigningMethod
		Header map[string]any
		Claims Claims
		Valid  bool
	}
	Parser        struct{}
	ParserOption  func(*Parser)
	Keyfunc       func(*Token) (any, error)
	SigningMethod interface{ Alg() string }
	Validator     struct{}

	SigningMethodHMAC struct{}
	SigningMethodRSA  struct{}
)

var SigningMethodHS256, SigningMethodNone SigningMethod

func (MapClaims) GetSubject() (string, error) { return "", nil }

func (RegisteredClaims) GetSubject() (string, error) { return "", nil }

func (MapClaims) GetIssuer() (string, error) { return "", nil }

func (RegisteredClaims) GetIssuer() (string, error) { return "", nil }

func (*SigningMethodHMAC) Alg() string { return "HS256" }

func (*SigningMethodRSA) Alg() string { return "RS256" }

func WithValidMethods(methods []string) ParserOption { return nil }

func WithIssuer(issuer string) ParserOption { return nil }

func WithAudience(audience ...string) ParserOption { return nil }

func WithAllAudiences(audience ...string) ParserOption { return nil }

func WithExpirationRequired() ParserOption { return nil }

func NewValidator(options ...ParserOption) *Validator { return &Validator{} }

func (*Validator) Validate(claims Claims) error { return nil }

func NewNumericDate(t time.Time) *NumericDate { return &NumericDate{t} }

func NewWithClaims(method SigningMethod, claims Claims) *Token { return &Token{Claims: claims} }

func New(method SigningMethod) *Token { return &Token{Claims: MapClaims{}} }

func (*Token) SignedString(key any) (string, error) { return "", nil }

func NewParser(options ...ParserOption) *Parser { return &Parser{} }

func (*Parser) ParseUnverified(token string, claims Claims) (*Token, []string, error) {
	return nil, nil, nil
}

func (*Parser) Parse(token string, key Keyfunc) (*Token, error) { return nil, nil }

func (*Parser) ParseWithClaims(token string, claims Claims, key Keyfunc) (*Token, error) {
	return nil, nil
}

func Parse(token string, key Keyfunc, options ...ParserOption) (*Token, error) { return nil, nil }

func ParseWithClaims(token string, claims Claims, key Keyfunc, options ...ParserOption) (*Token, error) {
	return nil, nil
}
