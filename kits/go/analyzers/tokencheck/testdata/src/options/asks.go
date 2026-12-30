package options

import (
	"errors"
	"log/slog"
	"strings"

	"github.com/golang-jwt/jwt/v5"
)

// A log line reads the issuer, and refuses nobody.
func logsClaims(raw string, key jwt.Keyfunc) error {
	claims := jwt.MapClaims{}
	if _, err := jwt.ParseWithClaims(raw, claims, key, methods); err != nil { // want `ParseWithClaims takes a token from any issuer and for any audience`
		return err
	}
	slog.Info("login", "iss", claims["iss"], "aud", claims["aud"])

	return nil
}

func logsVariables(raw string, key jwt.Keyfunc) (string, error) {
	claims := &jwt.RegisteredClaims{}
	if _, err := jwt.ParseWithClaims(raw, claims, key, methods); err != nil { // want `ParseWithClaims takes a token from any issuer and for any audience`
		return "", err
	}
	iss, err := claims.GetIssuer()
	if err != nil {
		return "", err
	}
	if len(claims.Audience) == 0 || iss == "" {
		return "", errors.New("no audience")
	}
	slog.Info("login", "iss", iss)

	return claims.Issuer, nil
}

func asksVariables(raw string, key jwt.Keyfunc, apps map[string]bool) error {
	claims := jwt.MapClaims{}
	if _, err := jwt.ParseWithClaims(raw, claims, key, methods); err != nil {
		return err
	}
	iss, _ := claims["iss"].(string)
	aud, _ := claims["aud"].(string)
	if strings.TrimSuffix(iss, "/") != "https://example.com" || !apps[aud] {
		return errors.New("not for us")
	}

	return nil
}

func tenantOf(issuer string) (string, error) { return "", nil }

func asksInOtherWays(raw string, key jwt.Keyfunc) error {
	claims := &jwt.RegisteredClaims{}
	if _, err := jwt.ParseWithClaims(raw, claims, key, methods); err != nil {
		return err
	}
	if _, err := tenantOf(claims.Issuer); err != nil {
		return err
	}
	for _, app := range claims.Audience {
		switch app {
		case "orders":
			return nil
		}
	}

	return errors.New("not for us")
}

// Without a signature, anyone can write the token.
func noSignature(raw string, key jwt.Keyfunc, isDev bool) {
	_ = jwt.WithValidMethods([]string{"RS256", "none"})             // want `WithValidMethods takes a token without a signature`
	_ = jwt.WithValidMethods([]string{jwt.SigningMethodNone.Alg()}) // want `WithValidMethods takes a token without a signature`

	mine := []string{"RS256"}
	if isDev {
		mine = append(mine, "none")
	}
	_ = jwt.WithValidMethods(mine) // want `WithValidMethods takes a token without a signature`

	_ = jwt.NewWithClaims(jwt.SigningMethodNone, jwt.MapClaims{"exp": 1}) // want `NewWithClaims makes a token without a signature`
	_ = jwt.New(jwt.SigningMethodNone)                                    // want `New makes a token without a signature`
}
