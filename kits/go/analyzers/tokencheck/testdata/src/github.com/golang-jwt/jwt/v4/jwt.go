// Package jwt is a stub of github.com/golang-jwt/jwt/v4.
package jwt

type (
	Claims         interface{ Valid() error }
	StandardClaims struct {
		ExpiresAt int64
		Subject   string
	}
	Token         struct{ Claims Claims }
	MapClaims     map[string]any
	Parser        struct{}
	ParserOption  func(*Parser)
	Keyfunc       func(*Token) (any, error)
	SigningMethod interface{ Alg() string }
)

var SigningMethodHS256 SigningMethod

func (StandardClaims) Valid() error { return nil }

func NewWithClaims(method SigningMethod, claims Claims) *Token { return &Token{Claims: claims} }

func (MapClaims) Valid() error { return nil }

func WithValidMethods(methods []string) ParserOption { return nil }

func Parse(token string, key Keyfunc, options ...ParserOption) (*Token, error) { return nil, nil }
