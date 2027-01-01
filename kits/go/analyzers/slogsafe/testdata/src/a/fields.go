package a

import (
	"log/slog"
	"net/http"
	"net/url"
)

type smtp struct {
	Host string
	Port int
	User string
	Pass string
}

type bankCard struct{ Holder, Number, CVC string }

type session struct {
	ID     string // the value of the session cookie
	UserID int64
}

type step struct {
	Name string
	Args []string
}

// No list of names knows each field that holds a secret, so a text in a struct is always reported.
func badFields(m smtp, c bankCard, s *session, steps []step) {
	slog.Info("sent", "smtp", m)       // want "logging struct a.smtp directly"
	slog.Info("paid", "card", c)       // want "logging struct a.bankCard directly"
	slog.Info("seen", "session", s)    // want "logging struct \\*a.session directly"
	slog.Info("applied", "all", steps) // want `logging \[\]a.step writes every field of each a.step`
}

// redactedHeaders keeps the cookie.
func redactedHeaders(h http.Header) http.Header {
	kept := h.Clone()
	kept.Del("Authorization")

	return kept
}

type fieldMask struct{ paths []string }

func applyMask(u User, m fieldMask) User { return u }

func maskIP(u User) User { return u }

// The name of a helper says that it hides something, and not that it hides all.
func badHelpers(r *http.Request, u User, m fieldMask, to *url.URL) {
	slog.Debug("sent", "headers", redactedHeaders(r.Header)) // want "logging net/http.Header may leak"
	slog.Debug("sent", "user", applyMask(u, m))              // want "logging struct a.User directly"
	slog.Debug("sent", "user", maskIP(u))                    // want "logging struct a.User directly"
	slog.Debug("sent", "url", to.Redacted())                 // want "logging raw URL or query string"
}

type issued struct {
	Token    string
	Position string // the job of who has it
}

func badIssued(i issued) {
	slog.Warn("issued", slog.String("token", i.Token)) // want "logging a field named for a secret"
}

func badJoinedNames(signInToken, linkedInClientSecret, proofOfPossessionToken string) {
	slog.Info("sent", "sign_in_token", signInToken)                        // want "logging a field named for a secret"
	slog.Info("sent", "linkedInClientSecret", linkedInClientSecret)        // want "logging a field named for a secret"
	slog.Info("sent", "proof_of_possession_token", proofOfPossessionToken) // want "logging a field named for a secret"
}

// Where a token came from, the two sides of a swap, a stock, and a leg of a chip.
func goodOtherNames(source, tokenIn, tokenOut, securityCode, pin string, isUsed bool, rate float64) {
	slog.Info("seen", "token_in_use", isUsed, "password_in_keychain", isUsed, "token_to_usd", rate)
	slog.Info("loaded", "token_from", source)
	slog.Info("swap", "token_in", tokenIn, "token_out", tokenOut)
	slog.Info("quote", "security_code", securityCode)
	slog.Info("toggled", "pin", pin)
}
