// Package yaml checks a YAML document as validate.Parse checks JSON: the same
// json tags, rules, paths and codes. go.yaml.in/yaml/v4 reads it as YAML 1.2,
// so no is a string, and a stream that is not one document, a repeated key, or
// aliases that repeat far more than the document holds fail as malformed. Every
// mapping key is a string, as in a JSON object, and a date, a time or a !!binary
// scalar stays the text it was written as, for the field's type to read: a
// string keeps 2026-12-21, a time.Time wants RFC 3339, and a []byte decodes the
// base64.
package yaml

import (
	"errors"
	"math"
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

// maxAliasRatio is how many times its size a document past MaxBody may grow to
// when each alias is written out. The library counts aliases, not what they
// repeat, so 2,000 aliases of one 500 KB string would take 4 GB.
const maxAliasRatio = 10

var (
	errAliases  = errors.New("yaml: aliases repeat too much")
	errRepeated = errors.New("yaml: a key is repeated")
)

// written is n's size with each alias written out. An alias inside its own
// anchor adds nothing: the library refuses it.
func written(n *goyaml.Node, sizes map[*goyaml.Node]int) int {
	if n.Alias != nil {
		n = n.Alias
	}
	if size, ok := sizes[n]; ok {
		return size
	}
	sizes[n] = 0
	size := len(n.Value) + 1
	for _, child := range n.Content {
		size = min(size+written(child, sizes), math.MaxInt/2)
	}
	sizes[n] = size

	return size
}

func decode(data []byte) (any, error) {
	var doc goyaml.Node
	if err := goyaml.Load(data, &doc); err != nil {
		return nil, err
	}
	if size := written(&doc, map[*goyaml.Node]int{}); size > max(validate.MaxBody, maxAliasRatio*len(data)) {
		return nil, errAliases
	}
	asWritten(&doc)
	if repeatsKey(&doc) {
		return nil, errRepeated
	}
	var value any
	err := doc.Load(&value, goyaml.WithUniqueKeys(false))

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

// repeatsKey reports whether a mapping has a key twice, by kind and text as the
// library tells keys apart. The library compares every two keys, so 100,000 of
// them would take it 27 seconds.
func repeatsKey(n *goyaml.Node) bool {
	type key struct {
		kind goyaml.Kind
		text string
	}
	seen := map[key]bool{}
	for i, child := range n.Content {
		if n.Kind == goyaml.MappingNode && i%2 == 0 {
			name := child
			if child.Alias != nil {
				name = child.Alias // *role : admin, where &role stands before a "role"
			}
			k := key{name.Kind, name.Value}
			if seen[k] {
				return true
			}
			seen[k] = true
		}
		if repeatsKey(child) {
			return true
		}
	}

	return false
}
