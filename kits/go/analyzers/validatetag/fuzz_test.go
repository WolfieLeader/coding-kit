package validatetag

import (
	"go/token"
	"go/types"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"

	"golang.org/x/tools/go/analysis"
)

// FuzzTagKeys holds tagKeys to reflect.StructTag.Lookup, the parser validator
// itself reads tags with: a tag written as key:"value" pairs lists exactly its
// keys, and every key it lists in any tag is one Lookup finds.
func FuzzTagKeys(f *testing.F) {
	f.Add("validate", "required", "json", "name,omitzero", `json:"a" validate:"b"`)
	f.Add("valdiate", `a"b\c`, "x", "", `validate:"min=1`)
	f.Add("a", "", "a", "é\x00", "  k:\"v\"  :\"x\" l:\"y\"")
	f.Fuzz(func(t *testing.T, k1, v1, k2, v2, raw string) {
		for _, key := range tagKeys(raw) {
			if _, ok := reflect.StructTag(raw).Lookup(key); !ok {
				t.Fatalf("tagKeys(%q) lists %q, which Lookup does not find", raw, key)
			}
		}
		if !validKey(k1) || !validKey(k2) {
			return
		}
		tag := k1 + ":" + strconv.Quote(v1) + " " + k2 + ":" + strconv.Quote(v2)
		if got := tagKeys(tag); !slices.Equal(got, []string{k1, k2}) {
			t.Fatalf("tagKeys(%q) = %q, want [%q %q]", tag, got, k1, k2)
		}
	})
}

// validKey reports a key reflect.StructTag accepts: no space, control
// character, colon or quote.
func validKey(k string) bool {
	return k != "" && !strings.ContainsFunc(k, func(r rune) bool { return r <= ' ' || r == ':' || r == '"' || r == 0x7f })
}

// FuzzCheckTags runs the tag checker on any validate tag against fields of
// every kind it reads. A panic here would abort the whole analyzer run on the
// consumer's code, and the same tag must always give the same reports.
func FuzzCheckTags(f *testing.F) {
	for _, seed := range []string{
		"required,email", "omitempty,required", "dive,keys,min=1,endkeys,required", "keys", "dive,dive,dive",
		"min=1.5", "gte=-1", "oneof=0x1 'a b' 2", "required_if=Count nil Name", "unique=SKU", "unique=Missing",
		"eqfield=Inner.Count", "eqfield=Items[0].SKU", "spicedb=x", "Required", "required, email", "a|b=|=c", "",
	} {
		f.Add(seed)
	}
	timePkg := types.NewPackage("time", "time")
	timeType := types.NewNamed(types.NewTypeName(token.NoPos, timePkg, "Time", nil), types.NewStruct(nil, nil), nil)
	durType := types.NewNamed(types.NewTypeName(token.NoPos, timePkg, "Duration", nil), types.Typ[types.Int64], nil)
	pkg := types.NewPackage("p", "p")
	item := types.NewStruct([]*types.Var{
		types.NewField(token.NoPos, pkg, "SKU", types.Typ[types.String], false),
		types.NewField(token.NoPos, pkg, "Tags", types.NewSlice(types.Typ[types.String]), false),
	}, nil)
	fieldTypes := []types.Type{
		types.Typ[types.String], types.Typ[types.Int], types.Typ[types.Uint8], types.Typ[types.Float32], types.Typ[types.Bool],
		types.NewPointer(types.Typ[types.Int]), types.NewSlice(item), types.NewArray(types.Typ[types.String], 2),
		types.NewMap(types.Typ[types.String], types.NewSlice(types.Typ[types.Int])), item, timeType, durType,
		types.NewInterfaceType(nil, nil), types.NewSlice(types.NewSlice(types.Typ[types.String])),
	}
	var fields []*types.Var
	for i, ft := range fieldTypes {
		fields = append(fields, types.NewField(token.NoPos, pkg, "F"+strconv.Itoa(i), ft, false))
	}
	fields = append(fields,
		types.NewField(token.NoPos, pkg, "Count", types.Typ[types.Int], false),
		types.NewField(token.NoPos, pkg, "Name", types.Typ[types.String], false),
		types.NewField(token.NoPos, pkg, "Items", types.NewSlice(item), false),
		types.NewField(token.NoPos, pkg, "Inner", item, false),
	)
	tags := make([]string, len(fields))
	tags[len(tags)-2] = `json:"items"`
	st := types.NewStruct(fields, tags)
	reports := func(tag string) []string {
		var out []string
		pass := &analysis.Pass{Pkg: pkg, Report: func(d analysis.Diagnostic) { out = append(out, d.Message) }}
		c := &checker{pass: pass, custom: map[string]bool{}, st: st}
		for _, ft := range fieldTypes {
			c.tags(tag, ft)
		}

		return out
	}
	f.Fuzz(func(t *testing.T, tag string) {
		got := reports(tag)
		if again := reports(tag); !slices.Equal(got, again) {
			t.Fatalf("tag %q: two runs reported\n%q\n%q", tag, got, again)
		}
	})
}
