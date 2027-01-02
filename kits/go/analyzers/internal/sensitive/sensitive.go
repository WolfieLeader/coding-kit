// Package sensitive says which names hold a secret or personal data.
//
// A name is read as words, so authToken, auth_token and auth-token are one
// name. It holds the data when it ends in a listed word: user.email does, and
// email.verified, a fact about it, does not. The TypeScript kit's
// sensitive-names.ts holds the same lists, and invariants/safe-logs.md and
// telemetry-keys.md the cases that both must agree on.
package sensitive

import (
	"regexp"
	"slices"
	"strings"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

var (
	// secrets and personal are what a name ends in: one word, or two words
	// written as one.
	secrets = []string{
		"password", "passwd", "passphrase", "secret", "token", "accesstoken", "refreshtoken", "sessiontoken",
		"clientsecret", "apikey", "privatekey", "secretkey", "signingkey", "encryptionkey", "authorization", "bearer",
		"jwt", "cookie", "setcookie", "creditcard", "cardnumber", "cvv", "ssn",
	}
	personal = []string{
		"email", "phone", "iban", "dob", "birthdate", "ipaddress", "clientip", "remoteip", "userip", "clientaddress",
		// A URL's query can hold a secret.
		"urlfull", "urlquery", "httpurl", "fullurl", "rawurl",
	}

	passwords = []string{"password", "passwd", "passphrase"}
	// passwordHashes are what a name of a stored password ends in: whoever has
	// the hash can test a list of guesses against it.
	passwordHashes = []string{
		"passwordhash", "passwdhash", "passphrasehash", "passhash", "pwdhash", "hashedpassword", "hashpassword",
	}

	// acts are first words of a text about a password: reset_password is a link.
	acts = []string{"change", "create", "forgot", "forgotten", "need", "needs", "require", "requires", "reset", "set", "show", "update"}

	// sameData are last words that still mean the data itself: phone_number.
	sameData = []string{"number", "address", "value", "raw"}
	// hidden are first words that leave no secret in it: has_password says yes
	// or no, and hashed_email is a hash.
	hidden = []string{"has", "is", "hashed", "masked", "redacted", "encrypted"}
	// opensNothing are words before "token" for a token of a page or of a
	// language model: next_page_token, time_to_first_token.
	opensNothing = []string{
		"page", "next", "prev", "previous", "cursor", "continuation", "first", "last", "stop", "max", "per",
	}
	// ownMachines come before an address that is ours, and not a visitor's.
	ownMachines = []string{"server", "host", "node", "pod"}

	// forms are last words for how a secret is written, what holds it, who has it, or which one of two it is:
	// tokenBytes, secretVal, signatureHeader, secretPrevious.
	forms = []string{
		"bytes", "string", "str", "text", "plain", "plaintext", "hex", "base64", "b64", "raw", "value", "sum", "input",
		"encoded", "decoded", "clear", "utf8", "val", "buf",
		"header", "hdr", "param", "given", "provided", "received", "expected", "stored", "confirm", "confirmation", "candidate",
		"guess", "sent", "submitted", "supplied", "presented", "got", "want", "wanted", "actual", "computed",
		"current", "previous", "prev", "old", "new", "live", "prod", "primary", "secondary",
	}

	// joins start what a name says of where a secret is from, or what it is for: tokenFromEnv, passwordToCheck.
	joins = []string{"from", "for", "to", "of", "by", "with", "in"}

	// picked are what a person picks, or a code of few digits: whoever has the hash finds it with a list of guesses.
	picked = []string{"password", "passwd", "passphrase", "pin", "otp"}
)

// loginCode matches the words of a name that holds a code that signs someone in, or lets them pick a new password. A pin
// alone is as likely a leg of a chip, and a security code that of a stock.
var loginCode = regexp.MustCompile(`(?:^| )(?:[ht]?otp|passcode|(?:access|account|card|login|member|user) pin|` +
	`(?:[ht]?otp|auth|backup|email|login|mfa|one time|pin|recovery|reset|sms|tfa|two factor|verification) code)$`)

// Core returns a name without what leaves its secret as it is: a number (token2), its form (tokenBytes), and where it
// is from (tokenFromEnv). What is left is token. A joining word counts only when a secret stands before it, and
// something after it: signInToken is whole, and so is the tokenIn of a swap.
func Core(name string, isSecret func(string) bool) string {
	words := typeutil.Words(name)
	last := len(words) - 1

	for at := 1; at < last && words[last] != "id"; at++ { // tokenToID is a vocabulary
		if words[at-1] == "sent" { // otpSentTo is an address
			continue
		}

		if before := withoutForm(words[:at]); slices.Contains(joins, words[at]) && isSecret(before) {
			return before
		}
	}

	return withoutForm(words)
}

func withoutForm(words []string) string {
	for last := len(words) - 1; last > 0; last-- {
		isForm := slices.Contains(forms, words[last]) || strings.Trim(words[last], "0123456789") == "" || words[last-1]+words[last] == "keybase"
		if !isForm || words[last-1]+words[last] == "authheader" {
			break
		}

		words = words[:last]
	}

	return strings.TrimRight(strings.Join(words, "_"), "0123456789")
}

// LoginCode says whether something with this name holds a code that signs someone in: otpCode and userPin do, statusCode
// and hasPin don't.
func LoginCode(name string) bool {
	words := typeutil.Words(name)

	return words[0] != "has" && words[0] != "is" && loginCode.MatchString(strings.Join(words, " "))
}

// PickedHash says whether something with this name holds the hash of what a person picked, or of a short code:
// password_hash, pinHash and hashedPin do, tokenHash doesn't.
func PickedHash(name string) bool { return PasswordHash(name) || HashOf(name, picked) }

// HashOf says whether a name is that of a hash of one of these: pinHash, passwordDigest, hashedPin.
func HashOf(name string, secrets []string) bool {
	words := typeutil.Words(name)
	last := len(words) - 1

	isIn := func(word string) bool { return slices.Contains(secrets, word) }
	isHash := words[last] == "hash" || words[last] == "digest"

	return words[0] != "has" && words[0] != "is" && (isHash && slices.ContainsFunc(words[:last], isIn) || words[0] == "hashed" && isIn(words[last]))
}

// Secret says whether something with this name holds a secret: auth_token and
// x-api-key do, token_count doesn't.
func Secret(name string) bool {
	words := typeutil.Words(name)
	at := find(words, secrets)

	return at >= 0 && (words[at] != "token" || at == 0 || !slices.Contains(opensNothing, words[at-1]))
}

// Password says whether something with this name holds a password: user_password
// does, reset_password doesn't.
func Password(name string) bool {
	words := typeutil.Words(name)

	return find(words, passwords) >= 0 && !slices.Contains(acts, words[0])
}

// PasswordHash says whether something with this name holds the hash of a
// password, or makes one: password_hash and hashedPassword do, commit_hash and
// has_password_hash don't.
func PasswordHash(name string) bool {
	words := typeutil.Words(name)
	last := len(words) - 1

	return words[0] != "has" && words[0] != "is" &&
		(slices.Contains(passwordHashes, words[last]) || last > 0 && slices.Contains(passwordHashes, words[last-1]+words[last]))
}

// PersonalData says whether something with this name holds a secret or
// personal data.
func PersonalData(name string) bool {
	words := typeutil.Words(name)
	if Secret(name) || len(words) == 1 && words[0] == "ip" {
		return true
	}

	at := find(words, personal)

	return at >= 0 && (words[at] != "ip" || at == 0 || !slices.Contains(ownMachines, words[at-1]))
}

// find returns where the listed name starts in words, or -1 when they don't
// end in one.
func find(words, names []string) int {
	if len(words) == 0 || slices.Contains(hidden, words[0]) {
		return -1
	}

	for last, word := range slices.Backward(words) {
		switch {
		case last > 0 && slices.Contains(names, words[last-1]+word):
			return last - 1
		case slices.Contains(names, word):
			return last
		case !slices.Contains(sameData, word):
			return -1
		}
	}

	return -1
}
