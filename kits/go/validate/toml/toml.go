// Package toml checks a TOML document as validate.Parse checks JSON: the same
// json tags, rules, paths and codes. github.com/pelletier/go-toml/v2 reads it,
// and a document that is not valid TOML, such as one that repeats a key, fails
// as malformed. A local date or time stays the text it was written as, and an
// offset date-time becomes RFC 3339 text, for the field's type to read.
package toml

import (
	"net/http"

	"github.com/go-playground/validator/v10"
	gotoml "github.com/pelletier/go-toml/v2"

	"github.com/WolfieLeader/coding-kit/kits/go/validate"
)

// Parse decodes data, one TOML document, into a T and checks it.
func Parse[T any](v *validator.Validate, data []byte) (T, error) {
	var doc any
	if err := gotoml.Unmarshal(data, &doc); err != nil {
		var zero T

		return zero, &validate.Error{Status: http.StatusBadRequest, Issues: []validate.Issue{{Code: "malformed"}}}
	}

	return validate.ParseValue[T](v, doc)
}
