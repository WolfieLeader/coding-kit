// Package yaml checks a YAML document as validate.Parse checks JSON: the same
// json tags, rules, paths and codes. go.yaml.in/yaml/v4 reads it as YAML 1.2,
// so no is a string, and a stream that is not one document, a repeated key, or
// aliasing past the library's limit fails as malformed. Every mapping key is a
// string, as in a JSON object, and a date, a time or a !!binary scalar stays
// the text it was written as, for the field's type to read: a string keeps
// 2026-12-21, a time.Time wants RFC 3339, and a []byte decodes the base64.
package yaml

import (
	"net/http"

	"github.com/go-playground/validator/v10"
	goyaml "go.yaml.in/yaml/v4"

	"github.com/WolfieLeader/coding-kit/kits/go/validate"
)

// Parse decodes data, one YAML document, into a T and checks it.
func Parse[T any](v *validator.Validate, data []byte) (T, error) {
	value, err := decode(data)
	if err != nil {
		var zero T

		return zero, &validate.Error{Status: http.StatusBadRequest, Issues: []validate.Issue{{Code: "malformed"}}}
	}

	return validate.ParseValue[T](v, value)
}

func decode(data []byte) (any, error) {
	var doc goyaml.Node
	if err := goyaml.Load(data, &doc); err != nil {
		return nil, err
	}
	asWritten(&doc)
	var value any
	err := doc.Load(&value)

	return value, err
}

// asWritten tags every mapping key but a merge key, and every timestamp or
// binary scalar, as a string.
func asWritten(n *goyaml.Node) {
	for i, child := range n.Content {
		if n.Kind == goyaml.MappingNode && i%2 == 0 && child.Kind == goyaml.ScalarNode && child.ShortTag() != "!!merge" {
			child.Tag = "!!str"
		}
		asWritten(child)
	}
	if tag := n.ShortTag(); n.Kind == goyaml.ScalarNode && (tag == "!!timestamp" || tag == "!!binary") {
		n.Tag = "!!str"
	}
}
