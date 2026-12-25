// Package sensitive says which names hold a secret or personal data.
//
// A name is read as words, so authToken, auth_token and auth-token are one
// name. It holds the data when it ends in a listed word: user.email does, and
// email.verified, a fact about it, does not. The TypeScript kit's
// sensitive-names.ts holds the same lists, and invariants/safe-logs.md and
// telemetry-keys.md the cases that both must agree on.
package sensitive

import (
	"slices"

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
)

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
