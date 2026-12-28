package b

import "slices"

// No guess arrives in this file.
func hasWord(tokens []string, word string) bool {
	return slices.Contains(tokens, word) || tokens[0] == word
}
