package a

import (
	"bytes"
	"reflect"
	"slices"
	"strings"
)

func badCompareCalls(apiToken, gotToken, passphrase, typed string, secret, guess []byte) int {
	if strings.Compare(apiToken, gotToken) == 0 { // want "compare secrets in constant time"
		return 1
	}

	if 0 != bytes.Compare(secret, guess) { // want "compare secrets in constant time"
		return 2
	}

	if slices.Equal(secret, guess) { // want "compare secrets in constant time"
		return 3
	}

	if reflect.DeepEqual(secret, guess) { // want "compare secrets in constant time"
		return 4
	}

	if passphrase == typed { // want "compare secrets in constant time"
		return 5
	}

	return 0
}

type issued struct{ Token string }

// An order is no check, and it needs which side is greater.
func goodOrder(all []issued, tokenCounts, before []int, secret, guess []byte) bool {
	slices.SortFunc(all, func(x, y issued) int { return strings.Compare(x.Token, y.Token) })

	return bytes.Compare(secret, guess) < 0 || slices.Equal(tokenCounts, before) || reflect.DeepEqual(tokenCounts, before)
}

// These say where a list goes on, or which request this is.
func goodMarks(cursorToken, syncToken, idempotencyToken, saved string) bool {
	return cursorToken == saved || syncToken != saved || idempotencyToken == saved
}
