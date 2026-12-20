package clean

import (
	"cmp"
	"encoding/json/jsontext"
	"fmt"

	"golang.org/x/exp/constraints"

	"example.com/fixtures/clean/http"
)

// Client returns the project's own default client. The ban on http.DefaultClient
// is on net/http, not on every package named http.
func Client() *http.Client { return http.DefaultClient }

// Sum adds integers of any width. The standard library has no constraint for them.
func Sum[T constraints.Integer](values ...T) T {
	var total T
	for _, v := range values {
		total += v
	}

	return total
}

// Larger returns the greater of two values.
func Larger[T cmp.Ordered](a, b T) T {
	// Before cmp.Ordered this was written with the constraint from x/exp:
	// func Larger[T constraints.Ordered](a, b T) T
	if a > b {
		return a
	}

	return b
}

// BUG(kit): Larger treats NaN as smaller than every number.

// Level is a log level that reads and writes itself as JSON.
// Bug reports about its text form go to the logging team.
type Level struct{ name string }

// String returns the level's name.
func (l Level) String() string { return l.name }

// MarshalJSONTo writes the level as a JSON string.
func (l Level) MarshalJSONTo(enc *jsontext.Encoder) error {
	if err := enc.WriteToken(jsontext.String(l.name)); err != nil {
		return fmt.Errorf("write level: %w", err)
	}

	return nil
}

// UnmarshalJSONFrom reads the level from a JSON string. It changes the level,
// so it has a pointer receiver, as UnmarshalJSON has.
func (l *Level) UnmarshalJSONFrom(dec *jsontext.Decoder) error {
	token, err := dec.ReadToken()
	if err != nil {
		return fmt.Errorf("read level: %w", err)
	}

	l.name = token.String()

	return nil
}

// print returns the level as text, in a package that has no use for the builtin of that name.
func print(l Level) string { return l.name }

// Name returns the name of a level that was read from data.
func Name(data []byte, dec *jsontext.Decoder) (string, error) {
	var (
		level Level
		err   error
	)

	if len(data) == 0 {
		return print(level), nil
	}

	if err = level.UnmarshalJSONFrom(dec); err != nil {
		return "", err
	}

	return print(level), nil
}
