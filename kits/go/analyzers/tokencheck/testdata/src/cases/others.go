package cases

import (
	"encoding/json"
	"log/slog"

	"github.com/golang-jwt/jwt/v5"
)

func verifyNotRevoked(raw string) error      { return nil }
func verifyTokenNotRevoked(raw string) error { return nil }
func verifyGoogleToken(raw string) error     { return nil }

// A check of something else says nothing about the signature.
func openNotRevoked(raw string) any {
	if verifyNotRevoked(raw) != nil || verifyTokenNotRevoked(raw) != nil {
		return nil
	}
	t, _, _ := jwt.NewParser().ParseUnverified(raw, jwt.MapClaims{}) // want `ParseUnverified reads the token and checks not`

	return t.Claims
}

func openVerified(raw string) any {
	if verifyGoogleToken(raw) != nil {
		return nil
	}
	t, _, _ := jwt.NewParser().ParseUnverified(raw, jwt.MapClaims{})

	return t.Claims
}

func logClaims(c jwt.MapClaims) {
	text, _ := json.Marshal(c)
	slog.Info("claims", "claims", c, "text", string(text))
}

func byValue(c claims) {}

// These get the claims and can't give them an end.
func onlyLogged(id string) {
	noExp := jwt.MapClaims{"sub": id}
	logClaims(noExp)
	_, _ = json.Marshal(noExp)
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, noExp) // want `this token has no end`

	mine := claims{UserID: id}
	byValue(mine)
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, mine) // want `this token has no end`
}

func logToken(token *jwt.Token) { slog.Info("token", "claims", token.Claims) }

func onlyLoggedToken(key []byte) (string, error) {
	token := jwt.New(jwt.SigningMethodHS256) // want `this token has no end`
	logToken(token)

	return token.SignedString(key)
}

func stampDeep(c jwt.MapClaims) { stamp(c) }

func copies(c jwt.MapClaims, more map[string]any) {
	for k, v := range more {
		c[k] = v
	}
}

func stampedDeep(id string, more map[string]any) {
	c := jwt.MapClaims{"sub": id}
	stampDeep(c)
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, c)

	other := jwt.MapClaims{"sub": id}
	copies(other, more)
	_ = jwt.NewWithClaims(jwt.SigningMethodHS256, other)
}

// Only one of the two tokens is asked.
func validOfOther(raw, other string, key jwt.Keyfunc) any {
	first, _ := jwt.Parse(raw, key, checks...) // want `Parse says with its error that the signature i`
	second, _ := jwt.Parse(other, key, checks...)
	if !second.Valid {
		return nil
	}

	return first.Claims
}

func VerifyBearer(raw string) error      { return nil }
func VerifyBearerScope(raw string) error { return nil }

func openBearer(raw string) any {
	if VerifyBearer(raw) != nil {
		return nil
	}
	t, _, _ := jwt.NewParser().ParseUnverified(raw, jwt.MapClaims{})

	return t.Claims
}

func openBearerScope(raw string) any {
	if VerifyBearerScope(raw) != nil {
		return nil
	}
	t, _, _ := jwt.NewParser().ParseUnverified(raw, jwt.MapClaims{}) // want `ParseUnverified reads the token and checks not`

	return t.Claims
}
