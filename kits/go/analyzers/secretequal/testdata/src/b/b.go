// Package b serves nothing and verifies nothing.
package b

// These tokens are words of a text.
func matches(term, token string) bool { return term == token }

// A password is one everywhere, and so is a token that says what it grants.
func check(password, stored string) bool { return password == stored } // want "compare secrets in constant time"

func reset(resetToken, stored string) bool { return resetToken == stored } // want "compare secrets in constant time"
