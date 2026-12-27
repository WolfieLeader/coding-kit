// Package validate decodes a JSON body into a typed value and checks it, on
// top of encoding/json/v2 and the application's own go-playground/validator.
// ParseXML and the yaml, toml and toon packages turn their documents into the
// same JSON, so one set of json tags gets every check below; ParseValue does it
// for any other decoder's output.
//
// It adds what the two leave out:
//   - The body is one JSON value other than null, at most MaxBody bytes,
//     sent as application/json, with no unknown or repeated keys, even
//     where T has an embed fallback.
//   - Every field must be present unless it is a pointer or an interface, or
//     is tagged omitzero or omitempty. Only those nillable fields accept null.
//     Go cannot tell a missing key from a zero value: without this, a missing
//     "active" is false and a missing "quantity" is 0, and no rule sees it.
//   - The validate tags run on a value that decoded cleanly, and each problem
//     comes back as a JSON Pointer and a code, never the value sent, so an
//     Error is safe to log and to send. An Error holds at most MaxIssues.
//
// Decode returns the zero T with any error: a handler never holds a value
// that failed a check.
package validate

import (
	"cmp"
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
	"unicode"

	"github.com/go-playground/validator/v10"
)

// MaxBody is the largest request body Decode reads, in bytes. A handler that
// takes more reads the body itself and calls Parse.
const MaxBody = 1 << 20

// MaxIssues is the most issues an Error holds. A body with more problems
// gets the first ones; the cap keeps the work linear in the body's size.
const MaxIssues = 100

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
	if path, ok := leftover(reflect.ValueOf(&out).Elem()); ok {
		return zero, fail(http.StatusBadRequest, path, "unknown_key")
	}
	var tree any
	if err := json.Unmarshal(data, &tree, numberLeaves); err != nil {
		return zero, decodeError(typ, err)
	}

	var w walk
	if tree == nil {
		w.add("null")
	}
	w.presence(typ, tree)
	issues := w.issues
	if len(issues) < MaxIssues {
		if tooMany(v, reflect.ValueOf(&out).Elem(), len(data)) {
			return zero, fail(http.StatusBadRequest, "", "malformed")
		}
		issues = append(issues, ruleIssues(v, typ, reflect.ValueOf(&out).Elem(), issues)...)
	}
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

// numberLeaves decodes every number of the presence tree as a leaf without
// reading it: presence needs only where values are, and a number too large
// for a float64 can still fit T, such as a jsontext.Value or a big.Int.
var numberLeaves = json.WithUnmarshalers(json.UnmarshalFromFunc(func(dec *jsontext.Decoder, v *any) error {
	if dec.PeekKind() != '0' {
		return errors.ErrUnsupported
	}
	*v = struct{}{}

	return dec.SkipValue()
}))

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

// field is one JSON member of a struct, as encoding/json/v2 names it, or an
// embed fallback. Fields of embedded structs sit in their parent's list.
type field struct {
	index    []int // the Go field path, through embedded structs
	typ      reflect.Type
	name     string
	tagged   bool // its json tag names it
	optional bool // may be missing
	nullable bool // may be null
	fallback bool // an embed map or jsontext.Value that holds unknown members
	fold     bool // matches a key in any case, ignoring _ and - (case:ignore)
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

// fieldsOf lists t's JSON members as encoding/json/v2 does (fields.go
// makeStructFields): breadth-first through embedded structs, walking into
// each struct type once. Of the fields that share a name, the shallowest
// wins, then the one its tag names; when that leaves a tie, v2 drops them all.
func fieldsOf(t reflect.Type) []field {
	if cached, ok := fieldCache.Load(t); ok {
		return cached.([]field) // fieldCache holds only []field.
	}
	type entry struct {
		typ   reflect.Type
		index []int
		visit bool // walk into its embedded structs
		unset bool // behind a nil pointer to an unexported struct, which v2 cannot allocate
	}
	var all []field
	queue := []entry{{t, nil, true, false}}
	seen := map[reflect.Type]bool{t: true}
	for len(queue) > 0 {
		e := queue[0]
		queue = queue[1:]
		for i := range e.typ.NumField() {
			index := append(slices.Clip(e.index), i)
			sf := e.typ.Field(i)
			f, embed, ok := fieldOf(sf, index)
			switch {
			case !ok:
			case embed != nil:
				if e.visit {
					unset := e.unset || !sf.IsExported() && sf.Type.Kind() == reflect.Pointer
					queue = append(queue, entry{embed, index, !seen[embed], unset})
				}
				seen[embed] = true
			default:
				// v2 fails a body that sets such a field (errNilField), so
				// it may only be missing.
				f.optional = f.optional || e.unset
				all = append(all, f)
			}
		}
	}
	fields := slices.DeleteFunc(slices.Clone(all), func(f field) bool {
		return !f.fallback && !dominant(f, all)
	})
	fieldCache.Store(t, fields)

	return fields
}

// fieldOf reads one struct field: a member or a fallback, or an embedded
// struct to walk into, or nothing (ok false).
func fieldOf(sf reflect.StructField, index []int) (f field, embed reflect.Type, ok bool) {
	tag, hasTag := sf.Tag.Lookup("json")
	if tag == "-" || (!sf.IsExported() && !sf.Anonymous) {
		return field{}, nil, false
	}
	name, opts, _ := strings.Cut(tag, ",")
	options := strings.Split(opts, ",")
	ft := deref(sf.Type)
	isStruct := ft.Kind() == reflect.Struct && !opaque(ft)
	switch {
	case isStruct && (slices.Contains(options, "embed") || (sf.Anonymous && name == "")):
		return field{}, ft, true
	case slices.Contains(options, "embed"):
		return field{index: index, typ: sf.Type, fallback: true}, nil, true
	}
	tagged := hasTag && name != ""
	if !tagged {
		name = sf.Name
	}

	return field{
		index:  index,
		typ:    sf.Type,
		name:   name,
		tagged: tagged,
		optional: nillable(sf.Type) || slices.Contains(options, "omitzero") ||
			slices.Contains(options, "omitempty"),
		nullable: nillable(sf.Type),
		fold:     slices.Contains(options, "case:ignore"),
	}, nil, true
}

// dominant reports whether no other member named like f is as shallow and as
// well tagged as f.
func dominant(f field, all []field) bool {
	for _, g := range all {
		if g.fallback || g.name != f.name || slices.Equal(g.index, f.index) {
			continue
		}
		if len(g.index) < len(f.index) || len(g.index) == len(f.index) && (g.tagged || !f.tagged) {
			return false
		}
	}

	return true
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
			member, name, ok := memberType(t, token)
			if !ok {
				return b.String()
			}
			b.WriteString("/" + pointerToken(name)) // a case:ignore key as T names it, not as sent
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
	seen := make(map[Issue]bool, len(issues))
	for _, issue := range issues {
		issue.Path = safePath(t, jsontext.Pointer(issue.Path))
		if !seen[issue] {
			seen[issue] = true
			out = append(out, issue)
		}
	}

	return out
}

// memberType finds t's member for key as encoding/json/v2 matches it: by its
// exact name, else by the folded name of a case:ignore field. It returns the
// member's type and its own name.
func memberType(t reflect.Type, key string) (reflect.Type, string, bool) {
	fields := fieldsOf(t)
	for _, f := range fields {
		if !f.fallback && f.name == key {
			return f.typ, f.name, true
		}
	}
	folded := foldName(key)
	for _, f := range fields {
		if f.fold && foldName(f.name) == folded {
			return f.typ, f.name, true
		}
	}

	return nil, "", false
}

var pointerEscaper = strings.NewReplacer("~", "~0", "/", "~1")

func pointerToken(s string) string {
	return pointerEscaper.Replace(s)
}

// trail is the place a walk is at, one token for each level. It becomes a path
// only where there is a problem to report: a path kept for every level of a
// deep document would hold the square of its size.
type trail []string

func (t trail) path() string {
	var b strings.Builder
	for _, token := range t {
		b.WriteString("/" + pointerToken(token))
	}

	return b.String()
}

// walk reports missing and null members, up to MaxIssues of them, and stops
// early when their paths, which hold the document's own keys, are long.
type walk struct {
	at     trail
	issues []Issue
	size   int // of the issues' paths
}

// enter runs check at a member or an item of the value the walk is at.
func (w *walk) enter(token string, check func()) {
	w.at = append(w.at, token)
	check()
	w.at = w.at[:len(w.at)-1]
}

func (w *walk) add(code string) {
	if len(w.issues) < MaxIssues && w.size <= 4*MaxBody {
		path := w.at.path()
		w.size += len(path)
		w.issues = append(w.issues, Issue{Path: path, Code: code})
	}
}

// presence reports missing and null members of v, the decoded JSON, against t.
func (w *walk) presence(t reflect.Type, v any) {
	if v == nil || opaque(t) || len(w.issues) >= MaxIssues {
		return
	}
	switch t.Kind() {
	case reflect.Pointer:
		w.presence(t.Elem(), v)
	case reflect.Struct:
		if obj, ok := v.(map[string]any); ok {
			w.members(t, obj)
		}
	case reflect.Slice, reflect.Array:
		items, _ := v.([]any)
		for i, item := range items {
			w.enter(strconv.Itoa(i), func() { w.element(t.Elem(), item) })
		}
	case reflect.Map:
		obj, _ := v.(map[string]any)
		for _, key := range slices.Sorted(maps.Keys(obj)) {
			w.enter(key, func() { w.element(t.Elem(), obj[key]) })
		}
	default:
	}
}

func (w *walk) element(t reflect.Type, v any) {
	if v == nil && !nillable(t) {
		w.add("null")

		return
	}
	w.presence(t, v)
}

// members reports t's missing and null members in obj.
func (w *walk) members(t reflect.Type, obj map[string]any) {
	fields := fieldsOf(t)
	for _, f := range fields {
		if !f.fallback {
			w.enter(f.name, func() { w.member(obj, f, fields) })
		}
	}
}

func (w *walk) member(obj map[string]any, f field, fields []field) {
	v, ok := member(obj, f, fields)
	switch {
	case !ok:
		if !f.optional {
			w.add("required")
		}
	case v == nil:
		if !f.nullable {
			w.add("null")
		}
	default:
		w.presence(f.typ, v)
	}
}

// leftover finds a member that encoding/json/v2 stored in an embed fallback,
// which it does instead of failing RejectUnknownMembers, and returns the
// path of the object that held it. A path ends at a map, since the client
// chose its keys.
func leftover(v reflect.Value) (string, bool) {
	if opaque(v.Type()) {
		return "", false
	}
	switch v.Kind() {
	case reflect.Pointer:
		if !v.IsNil() {
			return leftover(v.Elem())
		}
	case reflect.Struct:
		return memberLeftover(v)
	case reflect.Slice, reflect.Array:
		if !nested(v.Type().Elem()) {
			return "", false
		}
		for i := range v.Len() {
			if path, ok := leftover(v.Index(i)); ok {
				return "/" + strconv.Itoa(i) + path, true
			}
		}
	case reflect.Map:
		if !nested(v.Type().Elem()) {
			return "", false
		}
		for iter := v.MapRange(); iter.Next(); {
			if _, ok := leftover(iter.Value()); ok {
				return "", true
			}
		}
	default:
	}

	return "", false
}

func memberLeftover(v reflect.Value) (string, bool) {
	for _, f := range fieldsOf(v.Type()) {
		fv, err := v.FieldByIndexErr(f.index)
		if err != nil {
			continue // a nil embedded pointer, which decoding left empty
		}
		if f.fallback {
			if fv = reflect.Indirect(fv); fv.IsValid() && fv.Len() > 0 {
				return "", true
			}

			continue
		}
		if path, ok := leftover(fv); ok {
			return "/" + pointerToken(f.name) + path, true
		}
	}

	return "", false
}

// nested reports a type whose values can hold a struct, and so a fallback.
func nested(t reflect.Type) bool {
	switch t.Kind() {
	case reflect.Pointer, reflect.Struct, reflect.Slice, reflect.Array, reflect.Map:
		return true
	default:
		return false
	}
}

func deref(t reflect.Type) reflect.Type {
	if t.Kind() == reflect.Pointer {
		return t.Elem()
	}

	return t
}

// member finds f's value in a JSON object as encoding/json/v2 does: by its
// exact name, or for case:ignore by a name equal after folding that is not
// another member's exact name (v2 matches exact names first).
func member(obj map[string]any, f field, fields []field) (any, bool) {
	if v, ok := obj[f.name]; ok || !f.fold {
		return v, ok
	}
	want := foldName(f.name)
	for key, v := range obj {
		exact := slices.ContainsFunc(fields, func(g field) bool { return !g.fallback && g.name == key })
		if !exact && foldName(key) == want {
			return v, true
		}
	}

	return nil, false
}

// foldName folds a name as encoding/json/v2 does for case:ignore: case-blind,
// with _ and - removed (encoding/json/v2/fold.go).
func foldName(s string) string {
	return strings.Map(func(r rune) rune {
		if r == '_' || r == '-' {
			return -1
		}
		for {
			next := unicode.SimpleFold(r)
			if next <= r {
				return next
			}
			r = next
		}
	}, s)
}

// ruleIssues runs v's rules on a struct, or on the elements of a list or map,
// and reports each failure at its JSON path, skipping paths the presence
// check already reported, up to MaxIssues in all. validator walks a map in
// random order, so each map's issues are read in full and sorted by path.
func ruleIssues(v *validator.Validate, t reflect.Type, value reflect.Value, seen []Issue) []Issue {
	for value.Kind() == reflect.Pointer {
		if value.IsNil() {
			return nil
		}
		value, t = value.Elem(), t.Elem()
	}
	var err error
	switch t.Kind() {
	case reflect.Struct:
		err = v.Struct(value.Addr().Interface())
	case reflect.Slice, reflect.Array, reflect.Map:
		err = v.Var(value.Interface(), diveTag(t))
	default:
		return nil
	}
	errs := fieldErrors(err)
	reported := make(map[string]bool, len(seen))
	for _, issue := range seen {
		reported[issue.Path] = true
	}
	var issues []Issue
	start, inMap, mapPath := 0, false, "" // the issues of the map being read start at issues[start]
	for _, fe := range errs {
		namespace := fe.StructNamespace()
		if t.Kind() == reflect.Struct {
			_, namespace, _ = strings.Cut(namespace, ".") // drop the struct's own name
		}
		path, key := jsonPath(t, namespace)
		if !inMap || key < 0 || path[:key] != mapPath {
			sortByPath(issues[start:])
			if len(seen)+len(issues) >= MaxIssues {
				break
			}
			start, inMap = len(issues), key >= 0
			if inMap {
				mapPath = path[:key]
			}
		}
		if !covered(path, reported) {
			issues = append(issues, Issue{Path: path, Code: fe.Tag(), Param: fe.Param()})
		}
	}
	sortByPath(issues[start:])

	return issues[:min(len(issues), MaxIssues-len(seen))]
}

// diveTag is the tag that takes validator through the lists and maps of t to
// the structs at their end: "dive" goes down one level. Where no struct is at the
// end there is no rule to run, and a deeper dive panics on what an interface
// holds. omitnil passes a nil pointer to a list, on which dive panics too.
func diveTag(t reflect.Type) string {
	tag, seen := "dive", map[reflect.Type]bool{}
	for t = t.Elem(); !seen[t]; t = t.Elem() { // type Nest []Nest has no end
		seen[t] = true
		switch t.Kind() {
		case reflect.Pointer:
		case reflect.Slice, reflect.Array, reflect.Map:
			tag += ",omitnil,dive"
		case reflect.Struct:
			return tag
		default:
			return "dive"
		}
	}

	return "dive"
}

// fieldErrors is the failures in what validator returned, if any.
func fieldErrors(err error) validator.ValidationErrors {
	errs, _ := errors.AsType[validator.ValidationErrors](err)

	return errs
}

func sortByPath(issues []Issue) {
	slices.SortFunc(issues, func(a, b Issue) int {
		return cmp.Or(strings.Compare(a.Path, b.Path), strings.Compare(a.Code, b.Code), strings.Compare(a.Param, b.Param))
	})
}

// covered reports whether path or a parent of it was already reported.
func covered(path string, reported map[string]bool) bool {
	for {
		if reported[path] {
			return true
		}
		i := strings.LastIndexByte(path, '/')
		if i < 0 {
			return false
		}
		path = path[:i]
	}
}

// jsonPath turns validator's namespace of Go names below t ("Lines[0].SKU")
// into a JSON Pointer ("/lines/0/sku"), and returns where its first map key
// starts in it, or -1.
func jsonPath(t reflect.Type, namespace string) (string, int) {
	var b strings.Builder
	mapKey := -1
	for segment := range strings.SplitSeq(namespace, ".") {
		name, keys, bracketed := strings.Cut(segment, "[")
		for t.Kind() == reflect.Pointer {
			t = t.Elem()
		}
		if t.Kind() == reflect.Struct {
			if sf, ok := t.FieldByName(name); ok {
				if f, found := lookup(t, sf.Index[len(sf.Index)-1]); found && !f.fallback {
					b.WriteString("/" + pointerToken(f.name))
				}
				t = sf.Type
			}
		}
		for key := range strings.SplitSeq(strings.TrimSuffix(keys, "]"), "][") {
			if !bracketed {
				break
			}
			for t.Kind() == reflect.Pointer {
				t = t.Elem()
			}
			if t.Kind() == reflect.Map && mapKey < 0 {
				mapKey = b.Len()
			}
			b.WriteString("/" + pointerToken(key))
			if t.Kind() == reflect.Slice || t.Kind() == reflect.Array || t.Kind() == reflect.Map {
				t = t.Elem()
			}
		}
	}

	return b.String(), mapKey
}

// lookup finds t's own member at Go field index, not one of an embedded struct.
func lookup(t reflect.Type, index int) (field, bool) {
	for _, f := range fieldsOf(t) {
		if slices.Equal(f.index, []int{index}) {
			return f, true
		}
	}

	return field{}, false
}
