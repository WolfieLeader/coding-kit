package a

import (
	_ "net/http"
	"slices"
	"strings"
)

type vault struct {
	Name, OTP, otpCode, totpCode, passcode, resetCode, statusCode, countryCode string
	accessKey, privateKey, accessKeyID, token2, api_key_2, sha256              string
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

func badLists(v vault, token, given string) bool {
	return slices.Contains(v.tokens, given) || // want "compare secrets in constant time"
		slices.Index(v.secrets, given) >= 0 || // want "compare secrets in constant time"
		slices.Contains(v.apiKeys, given) || // want "compare secrets in constant time"
		slices.Contains([]string{v.Name, token}, given) || // want "compare secrets in constant time"
		v.secrets[0] == given || // want "compare secrets in constant time"
		given == v.tokens[1] // want "compare secrets in constant time"
}

func goodNames(v vault, given string) bool {
	return v.statusCode == given || v.countryCode == given || v.accessKeyID == given || v.sha256 == given || v.byUser["ada"] == given
}

func goodLists(v, existing vault, given, secretName string, known map[string]bool) bool {
	return known[given] || slices.Contains(v.designs, given) || slices.Contains(v.tokens, "none") || slices.Contains(v.secretNames, given) ||
		slices.Contains(v.secrets, secretName) || slices.Contains(v.tokens, existing.statusCode) || slices.Contains([]string{v.Name, "all"}, given)
}

// Which of two comes first says nothing about a guess, and a form asks for a password twice.
func goodPairs(token, other, password1, password2 string) bool {
	return strings.Compare(token, other) < 0 || password1 == password2
}
