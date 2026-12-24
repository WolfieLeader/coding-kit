// Package toml checks a TOML document as validate.Parse checks JSON: the same
// json tags, rules, paths and codes. github.com/pelletier/go-toml/v2 reads it,
// and a document that is not valid TOML, such as one that repeats a key, fails
// as malformed, as does one with tens of thousands of keys (see maxCompared). A
// local date or time stays the text it was written as, and an offset date-time
// becomes RFC 3339 text, for the field's type to read.
package toml

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/go-playground/validator/v10"
	gotoml "github.com/pelletier/go-toml/v2"
	"github.com/pelletier/go-toml/v2/unstable"

	"github.com/WolfieLeader/coding-kit/kits/go/validate"
)

// Parse decodes data, one TOML document, into a T and checks it.
func Parse[T any](v *validator.Validate, data []byte) (T, error) {
	var doc any
	if tooManyKeys(data) || gotoml.Unmarshal(data, &doc) != nil {
		var zero T

		return zero, &validate.Error{Status: http.StatusBadRequest, Issues: []validate.Issue{{Code: "malformed"}}}
	}

	return validate.ParseValue[T](v, doc)
}

// maxCompared is how many keys go-toml may compare, two or three seconds of work.
// It looks for each key among all the keys before it, so 1 MiB of short keys
// would take it 11 seconds. 60,000 keys fit, or 13,000 tables of three keys. The
// tables of an [[item]] list don't add up: each forgets the keys of the last.
const maxCompared = 1 << 31

// keys counts the keys that go-toml holds, and the most it compares.
type keys struct {
	held, compared int
	open           []list
}

// list is a [[name]] whose tables are being read, and the keys held before them.
type list struct {
	name string
	held int
}

func tooManyKeys(data []byte) bool {
	var k keys
	var p unstable.Parser
	p.Reset(data)
	for k.compared <= maxCompared && p.NextExpression() {
		node := p.Expression()
		if node.Kind == unstable.KeyValue {
			k.pair(node, 0)
		}
		if node.Kind == unstable.Table || node.Kind == unstable.ArrayTable {
			k.header(node)
		}
	}

	return k.compared > maxCompared
}

func (k *keys) header(node *unstable.Node) {
	var b strings.Builder
	for it := node.Key(); it.Next(); {
		b.WriteString(strconv.Quote(string(it.Node().Data)) + ".")
	}
	name := b.String()
	for len(k.open) > 0 && !strings.HasPrefix(name, k.open[len(k.open)-1].name) {
		k.open = k.open[:len(k.open)-1]
	}
	k.compared += k.held
	if n := len(k.open); node.Kind == unstable.ArrayTable && n > 0 && k.open[n-1].name == name {
		k.held = k.open[n-1].held

		return
	}
	k.add(node)
	if node.Kind == unstable.ArrayTable {
		k.open = append(k.open, list{name, k.held})
	}
}

// pair counts key = value in a table that starts after the first from keys.
func (k *keys) pair(node *unstable.Node, from int) {
	k.compared += k.held - from
	k.add(node)
	k.value(node.Value())
}

func (k *keys) add(node *unstable.Node) {
	for it := node.Key(); it.Next(); {
		k.held++
	}
}

func (k *keys) value(node *unstable.Node) {
	from := k.held
	for it := node.Children(); it.Next(); {
		child := it.Node()
		if child.Kind == unstable.KeyValue {
			k.pair(child, from)
		}
		if child.Kind == unstable.Array || child.Kind == unstable.InlineTable {
			k.held++
			k.value(child)
		}
	}
}
