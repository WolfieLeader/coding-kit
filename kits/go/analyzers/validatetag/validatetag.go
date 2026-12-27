// Package validatetag reports go-playground/validator `validate` struct tags
// that panic, or that never check what they say. validator reads a struct's
// tags the first time it validates that type, so a bad tag on a type that no
// test validates panics in production.
//
// It reports:
//   - a rule name one edit from a built-in rule ("requried"), or one that
//     differs only in case ("Required"), unless this package or a package it
//     imports registers it with RegisterValidation or RegisterAlias. A name
//     shorter than four letters counts only with two letters swapped ("lne"),
//     since a short custom rule ("zip") is one edit from many built-ins;
//   - an empty rule (",,"), a space around a rule ("required, email"),
//     "keys" not right after "dive", "endkeys" with no "keys", and "dive" on
//     a field that is not a slice, array or map;
//   - a rule on a field kind it panics on ("min" on a bool, "datetime" on a
//     time.Time), a number it cannot read ("max=1.5" on an int), "unique" on
//     values validator cannot hash ([][]string) or naming a missing field,
//     and a "spicedb" parameter it does not know;
//   - a rule that knows only some kinds on a field of type any, which JSON fills
//     with whatever kind the caller sent: "min=1" panics on true;
//   - a oneof value an integer field never equals ("oneof=a b" on an int);
//   - a cross-field rule ("eqfield", "required_if", "required_with", ...)
//     that names a field the struct does not have, often the JSON name: the
//     rule then never checks what it says;
//   - "required" or a required_* rule after "omitempty" or "omitzero", which
//     skip the empty value it would reject;
//   - a tag key one or two edits from "validate" ("valdate"), which validator
//     never reads.
//
// Unexported fields are skipped, as validator skips them by default. It knows
// validator's built-in rules as of validatorVersion. A struct kind
// other than time.Time is not checked, since RegisterCustomTypeFunc may turn
// it into another kind before the rules run.
package validatetag

import (
	"fmt"
	"go/ast"
	"go/constant"
	"go/token"
	"go/types"
	"maps"
	"reflect"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/inspect"
	"golang.org/x/tools/go/ast/inspector"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
)

// Analyzer reports validate struct tags that panic or never check what they say.
var Analyzer = &analysis.Analyzer{
	Name:      "validatetag",
	Doc:       "report go-playground/validator struct tags that panic or never check what they say",
	Requires:  []*analysis.Analyzer{inspect.Analyzer},
	Run:       run,
	FactTypes: []analysis.Fact{new(customRules)},
}

// customRules holds the rule names a package registers with validator, for
// the packages that import it.
type customRules struct{ Names []string }

func (*customRules) AFact() {}

func (f *customRules) String() string { return "customRules(" + strings.Join(f.Names, ", ") + ")" }

const (
	validatorPath = "github.com/go-playground/validator/v10"
	tagKey        = "validate"
)

// splitParams splits a parameter list as validator does: on spaces, with
// 'single quotes' around a value that holds one.
var splitParams = regexp.MustCompile(`'[^']*'|\S+`)

func run(pass *analysis.Pass) (any, error) {
	return typeutil.RunInspect(pass, func(insp *inspector.Inspector) {
		custom := registered(pass, insp)
		if len(custom) > 0 {
			pass.ExportPackageFact(&customRules{Names: slices.Sorted(maps.Keys(custom))})
		}
		for _, f := range pass.AllPackageFacts() {
			if rules, ok := f.Fact.(*customRules); ok {
				for _, name := range rules.Names {
					custom[name] = true
				}
			}
		}
		nodes := []ast.Node{(*ast.File)(nil), (*ast.StructType)(nil)}

		insp.WithStack(nodes, func(n ast.Node, push bool, _ []ast.Node) bool {
			if !push {
				return false
			}

			switch n := n.(type) {
			case *ast.File:
				return !typeutil.IsGenerated(n) && !typeutil.IsTestFile(pass, n)
			case *ast.StructType:
				if st, ok := pass.TypesInfo.TypeOf(n).(*types.Struct); ok {
					checkStruct(pass, custom, n, st)
				}
			}

			return true
		})
	})
}

// registered collects the rule names this package registers with constant
// names, so a custom rule near a built-in one is not taken for a typo.
func registered(pass *analysis.Pass, insp *inspector.Inspector) map[string]bool {
	names := map[string]bool{}
	for call := range inspector.All[*ast.CallExpr](insp) {
		fn := typeutil.CalleeFunc(pass.TypesInfo, call)
		if len(call.Args) == 0 || !(typeutil.IsMethod(fn, validatorPath, "Validate", "RegisterValidation") ||
			typeutil.IsMethod(fn, validatorPath, "Validate", "RegisterValidationCtx") ||
			typeutil.IsMethod(fn, validatorPath, "Validate", "RegisterAlias")) {
			continue
		}
		if tv := pass.TypesInfo.Types[call.Args[0]]; tv.Value != nil && tv.Value.Kind() == constant.String {
			names[constant.StringVal(tv.Value)] = true
		}
	}

	return names
}

// checker checks the tags of one struct type.
type checker struct {
	pass   *analysis.Pass
	custom map[string]bool
	st     *types.Struct
	pos    token.Pos
	inJSON bool // a document can fill this field
}

func (c *checker) report(format string, args ...any) {
	c.pass.Reportf(c.pos, "validate tag: "+format, args...)
}

func checkStruct(pass *analysis.Pass, custom map[string]bool, n *ast.StructType, st *types.Struct) {
	for _, f := range n.Fields.List {
		// validator skips unexported fields unless they are embedded (cache.go extractStructCache).
		if f.Tag == nil || len(f.Names) > 0 && !typeutil.IsExportedField(f) {
			continue
		}
		raw, _ := strconv.Unquote(f.Tag.Value) // the parser has read it
		for _, key := range tagKeys(raw) {
			if key != tagKey && distance(key, tagKey) <= 2 {
				pass.Reportf(f.Tag.Pos(), "struct tag key %q is not %q: validator never reads these rules", key, tagKey)
			}
		}
		if value, ok := reflect.StructTag(raw).Lookup(tagKey); ok {
			c := &checker{pass: pass, custom: custom, st: st, pos: f.Tag.Pos(), inJSON: reflect.StructTag(raw).Get("json") != "-"}
			c.tags(value, pass.TypesInfo.TypeOf(f.Type))
		}
	}
}

// tags walks a tag as validator's parser does (cache.go parseFieldTagsRecursive),
// with t the type its rules check, or nil once that is unknown.
func (c *checker) tags(tag string, t types.Type) {
	if tag == "" || tag == "-" {
		return
	}
	elems := strings.Split(tag, ",")
	omit := ""
	for i := 0; i < len(elems); i++ {
		switch e := elems[i]; e {
		case "dive":
			key, elem := c.collection(t)
			t, omit = elem, ""
			if i+1 < len(elems) && elems[i+1] == "keys" {
				end := slices.Index(elems[i+2:], "endkeys")
				if end < 0 {
					end = len(elems)
				} else {
					end += i + 2
				}
				c.tags(strings.Join(elems[i+2:end], ","), key)
				i = end
			}
		case "keys":
			c.report(`"keys" must come right after "dive": validator panics`)
		case "endkeys":
			if i < len(elems)-1 {
				c.report(`"endkeys" with no "keys" before it: validator panics`)
			}
		case "omitempty", "omitzero":
			omit = e
		case "omitnil", "structonly", "nostructlevel":
		default:
			c.alternatives(tag, e, omit, t)
		}
	}
}

// alternatives checks one element of a tag: rules joined by "|".
func (c *checker) alternatives(tag, elem, omit string, t types.Type) {
	for alt := range strings.SplitSeq(elem, "|") {
		name, param, _ := strings.Cut(alt, "=")
		if strings.TrimSpace(name) == "" {
			c.report("empty rule in %q: validator panics", tag)

			continue
		}
		if trimmed := strings.TrimSpace(name); trimmed != name {
			c.report("rule %q holds a space, which validator keeps, so it panics: write %q", name, trimmed)

			continue
		}
		if omit != "" && (name == "required" || strings.HasPrefix(name, "required_")) {
			c.report("%q after %q never fails: %s skips the empty value it would reject; drop one of them", name, omit, omit)
		}
		param = strings.ReplaceAll(strings.ReplaceAll(param, "0x2C", ","), "0x7C", "|")
		c.rule(name, param, t)
	}
}

// collection returns the key and element types "dive" moves to, and reports
// a field that is known not to be a slice, array or map.
func (c *checker) collection(t types.Type) (key, elem types.Type) {
	switch u := deref(t).(type) {
	case nil:
		return nil, nil
	case *types.Slice:
		return nil, u.Elem()
	case *types.Array:
		return nil, u.Elem()
	case *types.Map:
		return u.Key(), u.Elem()
	}
	if kindOf(t) != 0 {
		c.report(`"dive" on a field of type %s: validator panics; dive needs a slice, array or map`, t)
	}

	return nil, nil
}

func (c *checker) rule(name, param string, t types.Type) {
	r, known := rules[name]
	if !known {
		if near := nearest(name); len(near) > 0 && !c.custom[name] {
			c.report("unknown rule %q, did you mean %s? validator panics on the first check of this type",
				name, strings.Join(near, " or "))
		}

		return
	}
	k := kindOf(t)
	if r.kinds != 0 && k != 0 && !r.kinds.has(k) {
		c.report("%q on a field of type %s: validator panics", name, t)

		return
	}
	if r.kinds != 0 && c.inJSON && isAny(t) {
		c.report("%q on a field of type %s: validator panics when the document sends another kind, such as true: give the field a type", name, t)

		return
	}
	switch r.param {
	case pText:
	case pNumber:
		c.number(name, param, t, k)
	case pValues:
		c.values(name, param, k)
	case pField:
		c.field(name, param)
	case pFields:
		for _, f := range splitParams.FindAllString(param, -1) {
			c.field(name, f)
		}
	case pPairs:
		c.pairs(name, param)
	case pUnique:
		c.unique(param, t, k)
	case pSpiceDB:
		if !slices.Contains([]string{"", "permission", "type", "id"}, param) {
			c.report("spicedb=%s: validator panics; write spicedb=permission, spicedb=type or spicedb=id", param)
		}
	}
}

// number checks a size or comparison parameter the way validator reads it
// for the field's kind (baked_in.go isEq, hasLengthOf, isGt and the rest).
func (c *checker) number(name, param string, t types.Type, k kind) {
	var err error
	want := "a length"
	switch k {
	case kString:
		if name == "eq" || name == "ne" {
			return
		}
		_, err = strconv.ParseInt(param, 0, 64)
	case kSlice, kArray, kMap:
		_, err = strconv.ParseInt(param, 0, 64)
	case kInt:
		want = "an integer"
		_, err = strconv.ParseInt(param, 0, 64)
		if err != nil && typeutil.IsNamedType(derefNamed(t), "time", "Duration") {
			_, err = time.ParseDuration(param)
		}
	case kUint:
		want = "a non-negative integer"
		_, err = strconv.ParseUint(param, 0, 64)
	case kFloat:
		want = "a number"
		_, err = strconv.ParseFloat(param, floatBits(t))
	case kBool:
		want = "a bool"
		_, err = strconv.ParseBool(param)
	case kTime:
		// validator compares a time with the current time and never reads the parameter.
	}
	if err != nil {
		c.report("%s=%s on a field of type %s: validator panics, it cannot read %q as %s", name, param, t, param, want)
	}
}

// values checks oneof and noneof: an integer field is compared as its
// base-10 text, so any other spelling never matches (baked_in.go isOneOf).
func (c *checker) values(name, param string, k kind) {
	vals := splitParams.FindAllString(param, -1)
	if len(vals) == 0 && name == "oneof" {
		c.report("oneof with no values rejects every value")
	}
	if k != kInt && k != kUint {
		return
	}
	for _, v := range vals {
		v = strings.ReplaceAll(v, "'", "")
		base10 := false
		if k == kUint {
			n, err := strconv.ParseUint(v, 10, 64)
			base10 = err == nil && strconv.FormatUint(n, 10) == v
		} else {
			n, err := strconv.ParseInt(v, 10, 64)
			base10 = err == nil && strconv.FormatInt(n, 10) == v
		}
		if !base10 {
			c.report("%s value %q never equals an integer field: write the number in base 10", name, v)
		}
	}
}

// pairs checks field-value pairs: an odd count panics, and a value must read
// as the named field's kind (baked_in.go requireCheckFieldValue).
func (c *checker) pairs(name, param string) {
	ps := splitParams.FindAllString(param, -1)
	if len(ps)%2 != 0 {
		c.report("%s needs field value pairs, got %d words: validator panics", name, len(ps))

		return
	}
	for i := 0; i < len(ps); i += 2 {
		t, ok := c.field(name, ps[i])
		if !ok || t == nil {
			continue
		}
		value := strings.ReplaceAll(ps[i+1], "'", "")
		k := kindOf(t)
		// validator matches nil against a nil field, but reads a set pointer's
		// value, and a number or an array's length cannot read nil.
		if value == "nil" && nillable(t) && k != kInt && k != kUint && k != kFloat && k != kArray {
			continue
		}
		var err error
		switch k {
		case kInt, kSlice, kArray, kMap:
			_, err = strconv.ParseInt(value, 0, 64)
		case kUint:
			_, err = strconv.ParseUint(value, 0, 64)
		case kFloat:
			_, err = strconv.ParseFloat(value, floatBits(t))
		case kBool:
			if value != "true" && value != "false" {
				c.report("%s %s %s: %s is a bool, so only \"true\" matches; write true or false", name, ps[i], value, ps[i])
			}

			continue
		case kString, kTime:
			continue
		default: // a kind validator's check cannot know
			continue
		}
		if err != nil {
			c.report("%s %s %s: validator panics, it cannot read %q as %s's kind", name, ps[i], value, value, ps[i])
		}
	}
}

// unique takes no parameter on a slice, array or map, or the name of a field
// of the list's struct elements; on another kind it names a field of this
// struct of the same kind (baked_in.go isUnique). validator keys a map with
// each element, or the named field, after one pointer, so it panics on a
// value it cannot hash.
func (c *checker) unique(param string, t types.Type, k kind) {
	if !list.has(k) {
		switch {
		case k == 0:
		case param == "":
			c.report(`"unique" on a field of type %s: validator panics; it needs a slice, array or map`, t)
		default:
			c.uniqueField(param, t)
		}

		return
	}
	_, elem := c.collection(t)
	if param == "" || k == kMap {
		if !hashable(elem) {
			c.report(`"unique" on a list of %s: validator panics, it cannot hash them`, elem)
		}

		return
	}
	st, ok := deref(elem).(*types.Struct)
	if !ok || typeutil.IsNamedType(derefNamed(elem), "time", "Time") {
		if kindOf(elem) != 0 {
			c.report("unique=%s on a list of %s: validator panics; the parameter names a field of struct elements", param, elem)
		}

		return
	}
	ft, found := c.lookup(st, param)
	switch {
	case !found:
		c.report("unique=%s: the list's elements have no field %s: validator panics", param, param)
	case ft != nil && !hashable(ft):
		c.report("unique=%s on a list of %s: %s is a %s, and validator panics, it cannot hash it", param, elem, param, ft)
	}
}

// uniqueField checks unique=Name on a field that is not a list: validator
// compares it with this struct's field Name, and panics when there is none or
// its kind differs.
func (c *checker) uniqueField(param string, t types.Type) {
	obj, _, _ := types.LookupFieldOrMethod(c.st, false, c.pass.Pkg, param)
	v, ok := obj.(*types.Var)
	if !ok || !v.IsField() {
		c.report("unique=%s: this struct has no field %s: validator panics", param, param)

		return
	}
	if !sameKind(derefNamed(t), v.Type()) {
		c.report("unique=%s on a field of type %s: %s is a %s, and validator panics on a different kind", param, t, param, v.Type())
	}
}

// hashable reports whether a value of type t, after one pointer, can key a
// map. An interface or a type parameter may hold anything, so it counts.
func hashable(t types.Type) bool {
	if p, ok := t.Underlying().(*types.Pointer); ok {
		t = p.Elem()
	}
	if _, ok := types.Unalias(t).(*types.TypeParam); ok {
		return true
	}

	return types.Comparable(t)
}

// sameKind reports whether values of types a and b have the same reflect.Kind.
func sameKind(a, b types.Type) bool {
	ua, ub := a.Underlying(), b.Underlying()
	if ba, ok := ua.(*types.Basic); ok {
		bb, ok := ub.(*types.Basic)

		return ok && ba.Kind() == bb.Kind()
	}

	return reflect.TypeOf(ua) == reflect.TypeOf(ub)
}

// field reports a cross-field parameter that names no field of the struct,
// and returns that field's type when it can tell.
func (c *checker) field(name, path string) (types.Type, bool) {
	if path == "" {
		c.report("%s needs a field name", name)

		return nil, false
	}
	t, found := c.lookup(c.st, path)
	if !found {
		c.report("%s names %q, which is not a field of this struct, so the rule never checks what it says%s",
			name, path, c.hint(path))
	}

	return t, found
}

// hint names the Go field a JSON name or a miscased name stands for:
// validator finds fields by their Go names.
func (c *checker) hint(path string) string {
	for i := range c.st.NumFields() {
		f := c.st.Field(i)
		json, _, _ := strings.Cut(reflect.StructTag(c.st.Tag(i)).Get("json"), ",")
		if strings.EqualFold(f.Name(), path) || json == path {
			return fmt.Sprintf(": validator finds fields by their Go names, so write %q", f.Name())
		}
	}

	return ""
}

// lookup resolves a field path as validator does (util.go
// getStructFieldOKInternal): Go field names, promoted fields included, dots
// into nested structs, and an index or map key in brackets. It returns the
// field's type, or nil when it cannot follow the path further.
func (c *checker) lookup(st *types.Struct, path string) (types.Type, bool) {
	name, rest, dotted := strings.Cut(path, ".")
	bracket := strings.IndexByte(name, '[')
	if bracket >= 0 {
		name = name[:bracket]
	}
	obj, _, _ := types.LookupFieldOrMethod(st, false, c.pass.Pkg, name)
	v, ok := obj.(*types.Var)
	if !ok || !v.IsField() {
		return nil, false
	}
	if bracket >= 0 {
		return nil, true
	}
	if !dotted {
		return v.Type(), true
	}
	next, ok := deref(v.Type()).(*types.Struct)
	if !ok || typeutil.IsNamedType(derefNamed(v.Type()), "time", "Time") {
		return nil, true
	}

	return c.lookup(next, rest)
}

// tagKeys lists the keys of a struct tag, read as reflect.StructTag.Lookup does.
func tagKeys(tag string) []string {
	var keys []string
	for tag != "" {
		tag = strings.TrimLeft(tag, " ")
		i := 0
		for i < len(tag) && tag[i] > ' ' && tag[i] != ':' && tag[i] != '"' && tag[i] != 0x7f {
			i++
		}
		if i == 0 || i+1 >= len(tag) || tag[i] != ':' || tag[i+1] != '"' {
			break
		}
		value, err := strconv.QuotedPrefix(tag[i+1:])
		if err != nil {
			break
		}
		keys = append(keys, tag[:i])
		tag = tag[i+1+len(value):]
	}

	return keys
}

// nearest lists the built-in rules and keywords that name looks like a
// misspelling of.
func nearest(name string) []string {
	var near []string
	for _, known := range slices.Concat(slices.Collect(maps.Keys(rules)), keywords) {
		if typo(name, known) {
			near = append(near, strconv.Quote(known))
		}
	}
	slices.Sort(near)

	return near
}

// typo reports whether name looks like a misspelling of known: the same in
// another case, two letters swapped, or for a name of four letters or more,
// one edit other than a digit.
func typo(name, known string) bool {
	switch {
	case strings.EqualFold(name, known):
		return true
	case distance(name, known) != 1, stripDigits(name) == stripDigits(known):
		return false
	case len(name) >= 4:
		return true
	default:
		return len(name) == len(known) && sorted(name) == sorted(known)
	}
}

func sorted(s string) string {
	b := []byte(s)
	slices.Sort(b)

	return string(b)
}

func stripDigits(s string) string {
	return strings.Map(func(r rune) rune {
		if r >= '0' && r <= '9' {
			return -1
		}

		return r
	}, s)
}

// distance is the optimal string alignment distance: insertions, deletions,
// substitutions and swaps of two neighbors each cost one.
func distance(a, b string) int {
	d := make([][]int, len(a)+1)
	for i := range d {
		d[i] = make([]int, len(b)+1)
		d[i][0] = i
	}
	for j := range d[0] {
		d[0][j] = j
	}
	for i := 1; i <= len(a); i++ {
		for j := 1; j <= len(b); j++ {
			cost := 1
			if a[i-1] == b[j-1] {
				cost = 0
			}
			d[i][j] = min(d[i-1][j]+1, d[i][j-1]+1, d[i-1][j-1]+cost)
			if i > 1 && j > 1 && a[i-1] == b[j-2] && a[i-2] == b[j-1] {
				d[i][j] = min(d[i][j], d[i-2][j-2]+1)
			}
		}
	}

	return d[len(a)][len(b)]
}

// deref returns the underlying type after pointers, which validator follows
// before it runs a rule, or nil for a nil type.
func deref(t types.Type) types.Type {
	t = derefNamed(t)
	if t == nil {
		return nil
	}

	return t.Underlying()
}

// derefNamed follows pointers and keeps the type's name.
func derefNamed(t types.Type) types.Type {
	for {
		p, ok := types.Unalias(t).(*types.Pointer)
		if !ok {
			return t
		}
		t = p.Elem()
	}
}

// isAny reports any itself, also behind a pointer. An interface with a name or a
// method may hold only values that the program made, and so may a type parameter.
func isAny(t types.Type) bool {
	i, ok := types.Unalias(derefNamed(t)).(*types.Interface)

	return ok && i.Empty()
}

func nillable(t types.Type) bool {
	switch types.Unalias(t).Underlying().(type) {
	case *types.Pointer, *types.Slice, *types.Map:
		return true
	}

	return false
}

// kindOf is t's kind as validator's rules see it, or 0 when that is unknown:
// an interface, a type parameter, or a struct other than time.Time, which
// RegisterCustomTypeFunc may turn into another kind.
func kindOf(t types.Type) kind {
	named := derefNamed(t)
	if named == nil {
		return 0
	}
	if typeutil.IsNamedType(named, "time", "Time") {
		return kTime
	}
	switch u := named.Underlying().(type) {
	case *types.Basic:
		switch info := u.Info(); {
		case info&types.IsString != 0:
			return kString
		case info&types.IsBoolean != 0:
			return kBool
		case info&types.IsUnsigned != 0:
			return kUint
		case info&types.IsInteger != 0:
			return kInt
		case info&types.IsFloat != 0:
			return kFloat
		}
	case *types.Slice:
		return kSlice
	case *types.Array:
		return kArray
	case *types.Map:
		return kMap
	}

	return 0
}

func floatBits(t types.Type) int {
	if b, ok := deref(t).(*types.Basic); ok && b.Kind() == types.Float32 {
		return 32
	}

	return 64
}
