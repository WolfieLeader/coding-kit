// Package toon checks a TOON document as validate.Parse checks JSON: the same
// json tags, rules, paths and codes. github.com/toon-format/toon-go reads it in
// strict mode, so a length that does not match its rows, a repeated key or a
// misaligned line fails as malformed. TOON has one number type, as JavaScript
// does: a whole number up to 2^53 - 1 fills an integer field, and one past it
// may have been rounded, so it fills only a float field.
package toon

import (
	"math"
	"net/http"

	"github.com/go-playground/validator/v10"
	gotoon "github.com/toon-format/toon-go"

	"github.com/WolfieLeader/coding-kit/kits/go/validate"
)

// Parse decodes data, one TOON document, into a T and checks it.
func Parse[T any](v *validator.Validate, data []byte) (T, error) {
	doc, err := gotoon.Decode(data, gotoon.WithStrictMode(true))
	if err != nil {
		var zero T

		return zero, &validate.Error{Status: http.StatusBadRequest, Issues: []validate.Issue{{Code: "malformed"}}}
	}

	return validate.ParseValue[T](v, integers(doc))
}

// maxSafe is the largest integer below which a float64 holds every integer
// exactly: JavaScript's Number.MAX_SAFE_INTEGER.
const maxSafe = 1<<53 - 1

// integers turns each float64 that holds a whole number up to maxSafe into an
// int64, since toon-go decodes every number as a float64.
func integers(v any) any {
	switch v := v.(type) {
	case float64:
		if math.Abs(v) <= maxSafe && math.Trunc(v) == v {
			return int64(v)
		}
	case map[string]any:
		for key, item := range v {
			v[key] = integers(item)
		}
	case []any:
		for i, item := range v {
			v[i] = integers(item)
		}
	}

	return v
}
