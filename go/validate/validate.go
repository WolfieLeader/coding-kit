// Package validate decodes a JSON body into a typed value and checks it, on
// top of encoding/json/v2 and the application's own go-playground/validator.
//
// It adds what the two leave out:
//   - The body is one JSON value, at most MaxBody bytes, sent as
//     application/json, with no unknown or repeated keys.
//   - Every field must be present unless it is a pointer or an interface, or
//     is tagged omitzero or omitempty. Only those nillable fields accept null.
//     Go cannot tell a missing key from a zero value: without this, a missing
//     "active" is false and a missing "quantity" is 0, and no rule sees it.
//   - The validate tags run on a value that decoded cleanly, and each problem
//     comes back as a JSON Pointer and a code, never the value sent, so an
//     Error is safe to log and to send.
//
// Decode returns the zero T with any error: a handler never holds a value
// that failed a check.
package validate

import (
	"encoding"
	"encoding/json/jsontext"
	"encoding/json/v2"
	"errors"
	"io"
	"maps"
	"mime"
	"net/http"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"sync"

	"github.com/go-playground/validator/v10"
)

// MaxBody is the largest request body Decode reads, in bytes. A handler that
// takes more reads the body itself and calls Parse.
const MaxBody = 1 << 20

// Issue is one problem with the input: where it is, as a JSON Pointer ("" is
// the whole body), and what it is. Code is required, null, unknown_key,
// duplicate_key, invalid_type, malformed, too_large, unreadable,
// unsupported_media_type, or the validate tag that failed, with its parameter.
type Issue struct {
	Path  string `json:"path"`
	Code  string `json:"code"`
	Param string `json:"param,omitzero"`
}

// Error is the input's problems and the HTTP status that answers them.
type Error struct {
	Status int
	Issues []Issue
}

func (e *Error) Error() string {
	var b strings.Builder
	b.WriteString("validate:")
	for _, issue := range e.Issues {
		b.WriteString(" ")
		if issue.Path == "" {
			b.WriteString("(body)")
		} else {
			b.WriteString(issue.Path)
		}
		b.WriteString(" " + issue.Code)
		if issue.Param != "" {
			b.WriteString("=" + issue.Param)
		}
		b.WriteString(";")
	}

	return strings.TrimSuffix(b.String(), ";")
}

func fail(status int, path, code string) *Error {
	return &Error{Status: status, Issues: []Issue{{Path: path, Code: code}}}
}

// Decode reads r's body into a T and checks it with v. It answers a body that
// is not application/json with 415, one over MaxBody with 413, and every other
// problem with 400. Send the error with WriteError.
func Decode[T any](v *validator.Validate, w http.ResponseWriter, r *http.Request) (T, error) {
	var zero T
	media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || media != "application/json" {
		return zero, fail(http.StatusUnsupportedMediaType, "", "unsupported_media_type")
	}
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, MaxBody))
	if err != nil {
		if _, ok := errors.AsType[*http.MaxBytesError](err); ok {
			return zero, fail(http.StatusRequestEntityTooLarge, "", "too_large")
		}

		return zero, fail(http.StatusBadRequest, "", "unreadable")
	}

	return Parse[T](v, data)
}

// Parse is Decode for JSON that is not a request body, such as a queue message.
func Parse[T any](v *validator.Validate, data []byte) (T, error) {
	var out, zero T
	typ := reflect.TypeFor[T]()
	if err := json.Unmarshal(data, &out, json.RejectUnknownMembers(true)); err != nil {
		return zero, decodeError(typ, err)
	}
	var tree any
	if err := json.Unmarshal(data, &tree); err != nil {
		return zero, decodeError(typ, err)
	}

	var issues []Issue
	if tree == nil && !nillable(typ) {
		issues = append(issues, Issue{Code: "null"})
	}
	presence(typ, tree, "", &issues)
	issues = append(issues, ruleIssues(v, typ, reflect.ValueOf(&out).Elem(), issues)...)
	if len(issues) > 0 {
		return zero, &Error{Status: http.StatusBadRequest, Issues: safeIssues(typ, issues)}
	}

	return out, nil
}

// WriteError answers with an Error from Decode as RFC 9457 problem details,
// and with a bare 500 for any other error.
func WriteError(w http.ResponseWriter, err error) {
	e, ok := errors.AsType[*Error](err)
	if !ok {
		http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)

		return
	}
	body, err := json.Marshal(struct {
		Title  string  `json:"title"`
		Status int     `json:"status"`
		Issues []Issue `json:"issues"`
	}{http.StatusText(e.Status), e.Status, e.Issues})
	if err != nil {
		http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)

		return
	}
	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(e.Status)
	_, _ = w.Write(body)
}

func decodeError(t reflect.Type, err error) *Error {
	if syn, ok := errors.AsType[*jsontext.SyntacticError](err); ok {
		code := "malformed"
		if errors.Is(err, jsontext.ErrDuplicateName) {
			code = "duplicate_key"
		}

		return fail(http.StatusBadRequest, safePath(t, syn.JSONPointer), code)
	}
	if sem, ok := errors.AsType[*json.SemanticError](err); ok {
		code := "invalid_type"
		if errors.Is(err, json.ErrUnknownName) {
			code = "unknown_key"
		}

		return fail(http.StatusBadRequest, safePath(t, sem.JSONPointer), code)
	}

	return fail(http.StatusBadRequest, "", "malformed")
}

// field is one JSON member of a struct, as encoding/json/v2 names it.
type field struct {
	index    int
	name     string
	optional bool // may be missing
	nullable bool // may be null
	embedded bool // its fields sit in the parent object
}

var fieldCache sync.Map // reflect.Type -> []field

var (
	jsonUnmarshaler = reflect.TypeFor[json.Unmarshaler]()
	jsonFrom        = reflect.TypeFor[json.UnmarshalerFrom]()
	textUnmarshaler = reflect.TypeFor[encoding.TextUnmarshaler]()
)

func nillable(t reflect.Type) bool {
	return t.Kind() == reflect.Pointer || t.Kind() == reflect.Interface
}

// opaque reports a type that decodes itself, such as time.Time: its JSON is
// not a Go struct's members.
func opaque(t reflect.Type) bool {
	p := reflect.PointerTo(t)

	return p.Implements(jsonUnmarshaler) || p.Implements(jsonFrom) || p.Implements(textUnmarshaler)
}

func fieldsOf(t reflect.Type) []field {
	if cached, ok := fieldCache.Load(t); ok {
		return cached.([]field) //nolint:forcetypeassert // fieldCache holds only []field.
	}
	var fields []field
	for i := range t.NumField() {
		sf := t.Field(i)
		tag, hasTag := sf.Tag.Lookup("json")
		if tag == "-" || (!sf.IsExported() && !sf.Anonymous) {
			continue
		}
		name, opts, _ := strings.Cut(tag, ",")
		options := strings.Split(opts, ",")
		ft := sf.Type
		if ft.Kind() == reflect.Pointer {
			ft = ft.Elem()
		}
		if slices.Contains(options, "embed") || (sf.Anonymous && name == "" && ft.Kind() == reflect.Struct && !opaque(ft)) {
			fields = append(fields, field{index: i, embedded: true})

			continue
		}
		if !sf.IsExported() {
			continue
		}
		if !hasTag || name == "" {
			name = sf.Name
		}
		fields = append(fields, field{
			index: i,
			name:  name,
			optional: nillable(sf.Type) || slices.Contains(options, "omitzero") ||
				slices.Contains(options, "omitempty") || slices.Contains(options, "case:ignore"),
			nullable: nillable(sf.Type),
		})
	}
	fieldCache.Store(t, fields)

	return fields
}

// safePath keeps the part of a path that names t's own structure, its struct
// members and list indexes, and stops before a map key or an unknown member:
// those the client chose, and they can hold a secret or a line break.
func safePath(t reflect.Type, path jsontext.Pointer) string {
	var b strings.Builder
	for token := range path.Tokens() {
		for t.Kind() == reflect.Pointer {
			t = t.Elem()
		}
		switch {
		case opaque(t):
			return b.String()
		case t.Kind() == reflect.Struct:
			member, ok := memberType(t, token)
			if !ok {
				return b.String()
			}
			b.WriteString("/" + pointerToken(token))
			t = member
		case t.Kind() == reflect.Slice || t.Kind() == reflect.Array:
			if _, err := strconv.Atoi(token); err != nil {
				return b.String()
			}
			b.WriteString("/" + token)
			t = t.Elem()
		default:
			return b.String()
		}
	}

	return b.String()
}

// safeIssues passes every path through safePath and drops the repeats that
// leaves, such as two null values in one map.
func safeIssues(t reflect.Type, issues []Issue) []Issue {
	out := make([]Issue, 0, len(issues))
	for _, issue := range issues {
		issue.Path = safePath(t, jsontext.Pointer(issue.Path))
		if !slices.Contains(out, issue) {
			out = append(out, issue)
		}
	}

	return out
}

func memberType(t reflect.Type, name string) (reflect.Type, bool) {
	for _, f := range fieldsOf(t) {
		ft := t.Field(f.index).Type
		if !f.embedded {
			if f.name == name {
				return ft, true
			}

			continue
		}
		if ft.Kind() == reflect.Pointer {
			ft = ft.Elem()
		}
		if member, ok := memberType(ft, name); ok {
			return member, true
		}
	}

	return nil, false
}

func pointerToken(s string) string {
	return strings.NewReplacer("~", "~0", "/", "~1").Replace(s)
}

// presence reports missing and null members of v, the decoded JSON, against t.
func presence(t reflect.Type, v any, path string, out *[]Issue) {
	if v == nil || opaque(t) {
		return
	}
	switch t.Kind() {
	case reflect.Pointer:
		presence(t.Elem(), v, path, out)
	case reflect.Struct:
		if obj, ok := v.(map[string]any); ok {
			members(t, obj, path, out)
		}
	case reflect.Slice, reflect.Array:
		items, _ := v.([]any)
		for i, item := range items {
			element(t.Elem(), item, path+"/"+strconv.Itoa(i), out)
		}
	case reflect.Map:
		obj, _ := v.(map[string]any)
		for _, key := range slices.Sorted(maps.Keys(obj)) {
			element(t.Elem(), obj[key], path+"/"+pointerToken(key), out)
		}
	default:
	}
}

func element(t reflect.Type, v any, path string, out *[]Issue) {
	if v == nil && !nillable(t) {
		*out = append(*out, Issue{Path: path, Code: "null"})

		return
	}
	presence(t, v, path, out)
}

func members(t reflect.Type, obj map[string]any, path string, out *[]Issue) {
	for _, f := range fieldsOf(t) {
		ft := t.Field(f.index).Type
		if f.embedded {
			if ft.Kind() == reflect.Pointer {
				ft = ft.Elem()
			}
			members(ft, obj, path, out)

			continue
		}
		child := path + "/" + pointerToken(f.name)
		v, ok := obj[f.name]
		switch {
		case !ok:
			if !f.optional {
				*out = append(*out, Issue{Path: child, Code: "required"})
			}
		case v == nil:
			if !f.nullable {
				*out = append(*out, Issue{Path: child, Code: "null"})
			}
		default:
			presence(ft, v, child, out)
		}
	}
}

// ruleIssues runs v's rules on a struct and reports each failure at its JSON
// path, skipping paths the presence check already reported.
func ruleIssues(v *validator.Validate, t reflect.Type, value reflect.Value, seen []Issue) []Issue {
	for value.Kind() == reflect.Pointer {
		if value.IsNil() {
			return nil
		}
		value, t = value.Elem(), t.Elem()
	}
	if t.Kind() != reflect.Struct {
		return nil
	}
	errs, ok := errors.AsType[validator.ValidationErrors](v.Struct(value.Addr().Interface()))
	if !ok {
		return nil
	}
	var issues []Issue
	for _, fe := range errs {
		path := jsonPath(t, fe.StructNamespace())
		if !covered(path, seen) {
			issues = append(issues, Issue{Path: path, Code: fe.Tag(), Param: fe.Param()})
		}
	}

	return issues
}

func covered(path string, seen []Issue) bool {
	return slices.ContainsFunc(seen, func(issue Issue) bool {
		return path == issue.Path || strings.HasPrefix(path, issue.Path+"/")
	})
}

// jsonPath turns validator's namespace of Go names ("Order.Lines[0].SKU")
// into a JSON Pointer ("/lines/0/sku").
func jsonPath(t reflect.Type, namespace string) string {
	var b strings.Builder
	_, rest, _ := strings.Cut(namespace, ".")
	for segment := range strings.SplitSeq(rest, ".") {
		name, keys, _ := strings.Cut(segment, "[")
		for t.Kind() == reflect.Pointer {
			t = t.Elem()
		}
		if t.Kind() == reflect.Struct {
			if sf, ok := t.FieldByName(name); ok {
				if f, found := lookup(t, sf.Index[len(sf.Index)-1]); found && !f.embedded {
					b.WriteString("/" + pointerToken(f.name))
				}
				t = sf.Type
			}
		}
		for key := range strings.SplitSeq(strings.TrimSuffix(keys, "]"), "][") {
			if key == "" {
				continue
			}
			for t.Kind() == reflect.Pointer {
				t = t.Elem()
			}
			b.WriteString("/" + pointerToken(key))
			if t.Kind() == reflect.Slice || t.Kind() == reflect.Array || t.Kind() == reflect.Map {
				t = t.Elem()
			}
		}
	}

	return b.String()
}

func lookup(t reflect.Type, index int) (field, bool) {
	for _, f := range fieldsOf(t) {
		if f.index == index {
			return f, true
		}
	}

	return field{}, false
}
