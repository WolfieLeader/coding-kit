package validate

import (
	"bytes"
	"encoding/json/jsontext"
	"encoding/xml"
	"errors"
	"io"
	"net/http"
	"reflect"
	"strconv"

	"github.com/go-playground/validator/v10"
)

// ParseXML is Parse for an XML document. Its root element, whatever its name,
// is the T, and each element's attributes and child elements are its members
// by their json names, so one set of tags serves JSON and XML:
//   - A list member is the elements repeated under its name, and one empty
//     element is the empty list. A list that is the T, or an item of a list,
//     is one element whose children are the items, whatever their names. Any
//     other member repeated fails as duplicate_key.
//   - Text fills a number or a bool when it is one, and a string otherwise.
//     An element with no attributes, children or text fills a struct or a
//     map as an empty object.
//   - Text beside attributes or child elements fails as invalid_type.
//   - A DOCTYPE fails as malformed: it exists to declare entities, and
//     encoding/xml expands none of them.
func ParseXML[T any](v *validator.Validate, data []byte) (T, error) {
	var zero T
	root, err := xmlTree(data)
	if err != nil {
		return zero, fail(http.StatusBadRequest, "", "malformed")
	}
	typ := reflect.TypeFor[T]()
	var out bytes.Buffer
	w := xmlWriter{enc: jsontext.NewEncoder(&out, jsontext.AllowDuplicateNames(true))}
	if err := w.value(typ, root, false); err != nil {
		if e, ok := errors.AsType[*Error](err); ok {
			e.Issues = safeIssues(typ, e.Issues)

			return zero, e
		}

		// jsontext refuses to nest past 10000 levels (jsontext/state.go).
		return zero, fail(http.StatusBadRequest, "", "malformed")
	}

	return Parse[T](v, out.Bytes())
}

// xmlSpace is the white space of XML 1.0 (section 2.3, production S).
const xmlSpace = " \t\r\n"

var errXML = errors.New("validate: not one XML element")

// xmlNode is one element: its attributes other than namespace declarations,
// its child elements, and its text.
type xmlNode struct {
	name     string
	attrs    []xml.Attr
	children []*xmlNode
	text     []byte
}

func (n *xmlNode) structured() bool { return len(n.attrs) > 0 || len(n.children) > 0 }

func (n *xmlNode) hasText() bool { return len(bytes.Trim(n.text, xmlSpace)) > 0 }

// xmlTree reads one root element, with nothing but white space, comments and
// processing instructions around it.
func xmlTree(data []byte) (*xmlNode, error) {
	dec := xml.NewDecoder(bytes.NewReader(data))
	var root *xmlNode
	var open []*xmlNode
	for {
		tok, err := dec.Token()
		switch {
		case errors.Is(err, io.EOF) && root != nil:
			return root, nil
		case errors.Is(err, io.EOF):
			return nil, errXML
		case err != nil:
			return nil, err
		}
		switch t := tok.(type) {
		case xml.StartElement:
			if len(open) == 0 && root != nil {
				return nil, errXML
			}
			n := &xmlNode{name: t.Name.Local}
			for _, a := range t.Attr {
				if a.Name.Space != "xmlns" && (a.Name.Space != "" || a.Name.Local != "xmlns") {
					n.attrs = append(n.attrs, a)
				}
			}
			if len(open) == 0 {
				root = n
			} else {
				parent := open[len(open)-1]
				parent.children = append(parent.children, n)
			}
			open = append(open, n)
		case xml.EndElement:
			open = open[:len(open)-1]
		case xml.CharData:
			if len(open) > 0 {
				n := open[len(open)-1]
				n.text = append(n.text, t...)
			} else if len(bytes.Trim(t, xmlSpace)) > 0 {
				return nil, errXML
			}
		case xml.Directive:
			return nil, errXML
		}
	}
}

// xmlWriter writes an element tree as the JSON a T decodes from, so that
// Parse runs every check on it and reports each at its JSON path.
type xmlWriter struct {
	enc *jsontext.Encoder
	at  trail
}

// value writes n as a t. A nil t is a member T does not have: n's own shape
// decides what to write, and Parse reports the member as unknown_key.
func (w *xmlWriter) value(t reflect.Type, n *xmlNode, stringified bool) error {
	t = derefAll(t)
	switch {
	case t != nil && n.structured() && n.hasText():
		return fail(http.StatusBadRequest, w.at.path(), "invalid_type")
	case xmlList(t) && len(n.attrs) == 0 && !n.hasText():
		return w.list(t.Elem(), n.children)
	case n.structured():
		return w.object(t, n)
	case xmlObject(t) && !n.hasText():
		return errors.Join(w.enc.WriteToken(jsontext.BeginObject), w.enc.WriteToken(jsontext.EndObject))
	default:
		return w.scalar(t, n.text, stringified)
	}
}

func (w *xmlWriter) list(t reflect.Type, items []*xmlNode) error {
	if err := w.enc.WriteToken(jsontext.BeginArray); err != nil {
		return err
	}
	for i, item := range items {
		w.at = append(w.at, strconv.Itoa(i))
		if err := w.value(t, item, false); err != nil {
			return err
		}
		w.at = w.at[:len(w.at)-1]
	}

	return w.enc.WriteToken(jsontext.EndArray)
}

// object writes n's attributes, then its children grouped by name in the
// order each name first appears.
func (w *xmlWriter) object(t reflect.Type, n *xmlNode) error {
	if err := w.enc.WriteToken(jsontext.BeginObject); err != nil {
		return err
	}
	for _, a := range n.attrs {
		if err := w.member(t, a.Name.Local, []*xmlNode{{text: []byte(a.Value)}}); err != nil {
			return err
		}
	}
	var names []string
	byName := make(map[string][]*xmlNode, len(n.children))
	for _, c := range n.children {
		if _, ok := byName[c.name]; !ok {
			names = append(names, c.name)
		}
		byName[c.name] = append(byName[c.name], c)
	}
	for _, name := range names {
		if err := w.member(t, name, byName[name]); err != nil {
			return err
		}
	}

	return w.enc.WriteToken(jsontext.EndObject)
}

// member writes nodes as t's member name: as one list when the member is a
// list, and otherwise each under the name, so Parse reports a repeat.
func (w *xmlWriter) member(t reflect.Type, name string, nodes []*xmlNode) error {
	mt, stringified := xmlMember(t, name)
	w.at = append(w.at, name)
	defer func() { w.at = w.at[:len(w.at)-1] }()
	if lt := derefAll(mt); xmlList(lt) {
		if err := w.enc.WriteToken(jsontext.String(name)); err != nil {
			return err
		}
		if len(nodes) == 1 && !nodes[0].structured() && emptyListItem(lt.Elem(), nodes[0]) {
			nodes = nil // a lone empty element is the empty list
		}

		return w.list(lt.Elem(), nodes)
	}
	for _, n := range nodes {
		if err := w.enc.WriteToken(jsontext.String(name)); err != nil {
			return err
		}
		if err := w.value(mt, n, stringified); err != nil {
			return err
		}
	}

	return nil
}

// scalar writes text as a number or a bool when t is one and the text spells
// one (unless the field carries the json ",string" option), and as a string
// otherwise.
func (w *xmlWriter) scalar(t reflect.Type, text []byte, stringified bool) error {
	if t != nil && !opaque(t) {
		trimmed := jsontext.Value(bytes.Trim(text, xmlSpace))
		switch t.Kind() {
		case reflect.Bool:
			if string(trimmed) == "true" || string(trimmed) == "false" {
				if stringified {
					return w.enc.WriteToken(jsontext.String(string(trimmed)))
				}

				return w.enc.WriteValue(trimmed)
			}
		case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64,
			reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64, reflect.Uintptr,
			reflect.Float32, reflect.Float64:
			if trimmed.IsValid() && trimmed.Kind() == '0' {
				if stringified {
					return w.enc.WriteToken(jsontext.String(string(trimmed)))
				}

				return w.enc.WriteValue(trimmed)
			}
		default:
		}
	}

	return w.enc.WriteToken(jsontext.String(string(text)))
}

// xmlMember is the type of t's member name and whether its json tag carries the
// string option. An interface's members are interfaces too. It is nil when t has
// no such member or no members at all.
func xmlMember(t reflect.Type, name string) (reflect.Type, bool) {
	t = derefAll(t)
	switch {
	case t == nil || opaque(t):
		return nil, false
	case t.Kind() == reflect.Interface:
		return t, false
	case t.Kind() == reflect.Map:
		return t.Elem(), false
	case t.Kind() == reflect.Struct:
		f, ok := memberField(t, name)
		if !ok {
			return nil, false
		}

		return f.typ, f.stringified
	default:
		return nil, false
	}
}

// xmlList reports a list type. A byte slice or array is not one: JSON holds it
// as a base64 string.
func xmlList(t reflect.Type) bool {
	return t != nil && !opaque(t) && (t.Kind() == reflect.Slice || t.Kind() == reflect.Array) &&
		t.Elem().Kind() != reflect.Uint8
}

// emptyListItem reports whether a lone unstructured element stands for an empty
// list. String lists preserve whitespace-only text ("   "); non-string lists
// treat whitespace- and comment-only elements as empty so pretty-printed XML works.
func emptyListItem(elem reflect.Type, n *xmlNode) bool {
	elem = derefAll(elem)
	if elem != nil && !opaque(elem) && elem.Kind() == reflect.String {
		return len(n.text) == 0
	}

	return !n.hasText()
}

func xmlObject(t reflect.Type) bool {
	return t != nil && !opaque(t) && (t.Kind() == reflect.Struct || t.Kind() == reflect.Map)
}

func derefAll(t reflect.Type) reflect.Type {
	for t != nil && t.Kind() == reflect.Pointer {
		t = t.Elem()
	}

	return t
}
