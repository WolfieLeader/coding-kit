package a

import (
	"bytes"
	"cmp"
	_ "net/http"
	"os"
	"slices"
	"strings"
)

type vault struct {
	Name, OTP, otpCode, totpCode, passcode, resetCode, statusCode, countryCode string
	accessKey, privateKey, accessKeyID, token2, api_key_2, sha256              string
	pinHash, otpHash, fileHash, tokenHash                                      string
	tokens, secrets, apiKeys, designs, secretNames                             []string
	byUser                                                                     map[string]string
}

func badCodes(v vault, given string) bool {
	return v.OTP == given || // want "compare secrets in constant time"
		v.otpCode == given || // want "compare secrets in constant time"
		given != v.totpCode || // want "compare secrets in constant time"
		v.passcode == given || // want "compare secrets in constant time"
		v.resetCode == given // want "compare secrets in constant time"
}

func badKeys(v vault, given, recoveryCode, one_time_code string) bool {
	return v.accessKey == given || // want "compare secrets in constant time"
		v.privateKey == given || // want "compare secrets in constant time"
		v.token2 == given || // want "compare secrets in constant time"
		v.api_key_2 == given || // want "compare secrets in constant time"
		recoveryCode == given || // want "compare secrets in constant time"
		one_time_code == given // want "compare secrets in constant time"
}

func badHashes(v vault, given string) bool {
	return v.pinHash == given || // want "compare secrets in constant time"
		v.otpHash == given // want "compare secrets in constant time"
}

func badLists(v vault, token, given string) bool {
	return slices.Contains(v.tokens, given) || // want "compare secrets in constant time"
		slices.Index(v.secrets, given) >= 0 || // want "compare secrets in constant time"
		slices.Contains(v.apiKeys, given) || // want "compare secrets in constant time"
		slices.Contains([]string{v.Name, token}, given) || // want "compare secrets in constant time"
		v.secrets[0] == given || // want "compare secrets in constant time"
		given == v.tokens[1] // want "compare secrets in constant time"
}

func goodNames(v vault, given string) bool {
	return v.statusCode == given || v.countryCode == given || v.accessKeyID == given || v.sha256 == given || v.byUser["ada"] == given ||
		v.fileHash == given || v.tokenHash == given
}

func goodLists(v, existing vault, given, secretName string, known map[string]bool) bool {
	return known[given] || slices.Contains(v.designs, given) || slices.Contains(v.tokens, "none") || slices.Contains(v.secretNames, given) ||
		slices.Contains(v.secrets, secretName) || slices.Contains(v.tokens, existing.statusCode) || slices.Contains([]string{v.Name, "all"}, given)
}

// Which of two comes first says nothing about a guess, and a form asks for a password twice.
func goodPairs(token, other, password1, password2 string) bool {
	return strings.Compare(token, other) < 0 || password1 == password2
}

// The tokens of a text are its words.
func goodListOfWords(text, word string) bool {
	tokens := strings.Split(text, " ")
	var secrets = strings.FieldsFunc(text, func(r rune) bool { return r == ',' })

	return slices.Contains(tokens, word) || tokens[0] == word || slices.Index(secrets, word) > 0
}

func badListOfWords(v vault, text, given string) bool {
	tokens := strings.Split(text, " ")
	tokens = v.tokens

	return slices.Contains(tokens, given) // want "compare secrets in constant time"
}

// The secrets of the environment are secrets, whatever cuts them apart.
func badListOfEnv(given string) bool {
	tokens := strings.Split(os.Getenv("API_TOKENS"), ",")
	secrets := strings.Fields(strings.TrimSpace(os.Getenv("WEBHOOK_SECRETS")))
	raw := os.Getenv("API_KEYS")
	apiKeys := strings.FieldsFunc(raw, func(r rune) bool { return r == ',' })
	passwords := strings.Split(os.Getenv("OLD_PASSWORD"), ",")

	return slices.Contains(tokens, given) || // want "compare secrets in constant time"
		slices.Index(secrets, given) >= 0 || // want "compare secrets in constant time"
		slices.Contains(apiKeys, given) || // want "compare secrets in constant time"
		passwords[0] == given // want "compare secrets in constant time"
}

// Neither how the variable is read, nor a default, nor what trims it makes them a text.
func badListOfEnvInSteps(given string) bool {
	raw, ok := os.LookupEnv("API_TOKENS")
	if !ok {
		raw = "dev"
	}
	tokens := strings.Split(raw, ",")
	secrets := strings.Split(strings.Trim(os.Getenv("WEBHOOK_SECRETS"), ","), ",")
	passwords := strings.Fields(cmp.Or(os.Getenv("OLD_PASSWORDS"), "dev"))
	trimmed := os.Getenv("API_KEYS")
	trimmed = strings.TrimSpace(trimmed)
	apiKeys := strings.Split(trimmed, ",")

	return slices.Contains(tokens, given) || // want "compare secrets in constant time"
		slices.Contains(secrets, given) || // want "compare secrets in constant time"
		slices.Contains(passwords, given) || // want "compare secrets in constant time"
		slices.Contains(apiKeys, given) // want "compare secrets in constant time"
}

var admin, _ = os.LookupEnv("ADMIN_TOKEN")

func badLookupEnv(given string) bool {
	want, ok := os.LookupEnv("WEBHOOK_SECRET")

	return ok && given == want || // want "compare secrets in constant time"
		given == admin // want "compare secrets in constant time"
}

func goodOtherLists(given string) bool {
	origins := strings.Split(os.Getenv("ALLOWED_ORIGINS"), ",")
	levels := strings.Fields(os.Getenv("LOG_LEVELS"))
	flags, _ := os.LookupEnv("FEATURE_FLAGS")
	tokens := strings.Split(flags, ",")
	reused := os.Getenv("API_TOKENS")
	reused = os.Getenv("STOP_WORDS")
	secrets := strings.Split(reused, ",")

	return slices.Contains(origins, given) || slices.Contains(levels, given) || slices.Contains(tokens, given) ||
		slices.Contains(secrets, given) || flags == given
}

func goodListOfEnv(word string) bool {
	tokens := strings.Split(os.Getenv("STOP_WORDS"), ",")
	raw := os.Getenv("GREETING")
	secrets := strings.Fields(raw)
	apiKeys := strings.Split(os.Getenv("API_KEY_PATH"), "/")

	return slices.Contains(tokens, word) || slices.Contains(secrets, word) || slices.Contains(apiKeys, word)
}

func badSwitch(v vault, given, other string) bool {
	switch v.privateKey {
	case "none":
		return false
	case given, // want "compare secrets in constant time"
		other: // want "compare secrets in constant time"
		return true
	}

	switch given {
	case v.accessKey: // want "compare secrets in constant time"
		return true
	}

	return false
}

func goodSwitch(v vault, given string) bool {
	switch v.accessKeyID {
	case given:
		return true
	}

	switch {
	case v.Name == given:
		return true
	}

	return false
}

// Secret is the type of the kit's template templates/redacted.
type Secret[T any] struct{ value func() T }

func (s Secret[T]) Expose() T { return s.value() }

type exposed struct{}

func (exposed) Expose() string { return "" }

func badExposed(given string, key Secret[string], raw Secret[[]byte], port Secret[int], page exposed) bool {
	if given == key.Expose() { // want "compare secrets in constant time"
		return true
	}
	if bytes.Equal([]byte(given), raw.Expose()) { // want "compare secrets in constant time"
		return true
	}

	return key.Expose() == "" || port.Expose() == len(given) || given == page.Expose()
}
