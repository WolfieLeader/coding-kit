package validate_test

import (
	"bytes"
	"encoding/json/v2"
	"errors"
	"fmt"
	"math"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/go-playground/validator/v10"

	"github.com/WolfieLeader/coding-kit/kits/go/validate"
	"github.com/WolfieLeader/coding-kit/kits/go/validate/toml"
	"github.com/WolfieLeader/coding-kit/kits/go/validate/toon"
	"github.com/WolfieLeader/coding-kit/kits/go/validate/yaml"
)

// FuzzDoc takes each path Parse has: an embedded struct, a case:ignore
// member, a nullable pointer, lists and a map of structs with rules, a float,
// a time.Time and an embed fallback that must stay empty.
type FuzzDoc struct {
	Meta

	ID    int64           `json:"id"            validate:"gt=0"`
	Name  string          `json:"name,case:ignore" validate:"max=8"`
	Note  *string         `json:"note"`
	Tags  []string        `json:"tags,omitzero"  validate:"max=3,dive,min=1"`
	Lines []Line          `json:"lines,omitzero" validate:"dive"`
	ByKey map[string]Line `json:"by_key,omitzero" validate:"dive"`
	Ratio float64         `json:"ratio,omitzero"`
	At    time.Time       `json:"at,omitzero"`
	Extra map[string]any  `json:",embed"`
}

// FuzzDoc's own names: an issue path holds only these and list indexes, never
// a map key or an unknown member the client chose.
var (
	fuzzMembers = map[string]bool{
		"source": true, "id": true, "name": true, "note": true, "tags": true, "lines": true,
		"by_key": true, "ratio": true, "at": true, "sku": true, "qty": true,
	}
	fuzzRules = map[string][]string{"gt": {"0"}, "max": {"3", "8"}, "min": {"1"}, "gte": {"1"}}
	fuzzCodes = map[string]bool{
		"required": true, "null": true, "unknown_key": true, "duplicate_key": true,
		"invalid_type": true, "malformed": true,
	}
)

const fuzzJSON = `{"source":"web","id":7,"NAME":"ann","note":null,"tags":["x"],` +
	`"lines":[{"sku":"A1","qty":2}],"by_key":{"k":{"sku":"B","qty":1}},"ratio":0.5,"at":"2026-12-21T10:00:00+02:00"}`

// checkDoc asserts what every format promises for one document: the same
// answer twice; an accepted value with no unknown members, that passes its
// rules, and whose own JSON Parse accepts as the same value; and an error with
// the zero value, 1 to MaxIssues issues, known codes, and paths made only of
// FuzzDoc's names.
func checkDoc(t *testing.T, v *validator.Validate, parse func() (FuzzDoc, error)) {
	t.Helper()
	got, err := parse()
	again, errAgain := parse()
	if !reflect.DeepEqual(got, again) || fmt.Sprint(err) != fmt.Sprint(errAgain) {
		t.Fatalf("two answers to one document:\n%+v, %v\n%+v, %v", got, err, again, errAgain)
	}
	if err != nil {
		checkError(t, got, err)

		return
	}
	if got.Extra != nil {
		t.Fatalf("accepted unknown members %v", got.Extra)
	}
	if rules := v.Struct(got); rules != nil {
		t.Fatalf("accepted %+v, which fails its rules: %v", got, rules)
	}
	data, err := json.Marshal(got, json.Deterministic(true))
	if err != nil {
		t.Fatalf("accepted %+v, which does not marshal: %v", got, err)
	}
	back, err := validate.Parse[FuzzDoc](v, data)
	if err != nil {
		t.Fatalf("accepted a value whose own JSON fails: %s: %v", data, err)
	}
	if data2, _ := json.Marshal(back, json.Deterministic(true)); !bytes.Equal(data, data2) {
		t.Fatalf("round trip changed the value:\n%s\n%s", data, data2)
	}
}

func checkError(t *testing.T, got FuzzDoc, err error) {
	t.Helper()
	e, ok := errors.AsType[*validate.Error](err)
	if !ok {
		t.Fatalf("error %T is not a *validate.Error: %v", err, err)
	}
	if !reflect.ValueOf(got).IsZero() {
		t.Fatalf("value %+v came back with error %v", got, err)
	}
	if e.Status != 400 || len(e.Issues) == 0 || len(e.Issues) > validate.MaxIssues {
		t.Fatalf("status %d with %d issues: %v", e.Status, len(e.Issues), err)
	}
	seen := map[validate.Issue]bool{}
	for _, issue := range e.Issues {
		if seen[issue] {
			t.Fatalf("issue %+v twice: %v", issue, err)
		}
		seen[issue] = true
		if !(fuzzCodes[issue.Code] && issue.Param == "") && !slices.Contains(fuzzRules[issue.Code], issue.Param) {
			t.Fatalf("unknown code %q=%q: %v", issue.Code, issue.Param, err)
		}
		if issue.Path == "" {
			continue
		}
		tokens := strings.Split(issue.Path, "/")
		if tokens[0] != "" {
			t.Fatalf("path %q is not a JSON Pointer: %v", issue.Path, err)
		}
		for _, token := range tokens[1:] {
			if _, notIndex := strconv.Atoi(token); notIndex != nil && !fuzzMembers[token] {
				t.Fatalf("path %q holds %q, which FuzzDoc does not name: %v", issue.Path, token, err)
			}
		}
	}
}

func fuzzValidator() *validator.Validate {
	return validator.New(validator.WithRequiredStructEnabled())
}

func FuzzParse(f *testing.F) {
	for _, seed := range []string{
		fuzzJSON,
		`{"source":"web","id":7,"name":"ann","note":"n"}`,
		`{"source":"web","id":0,"Name":"too long a name","note":null,"tags":["","",""," "]}`,
		`{"source":"web","id":1,"name":"a","note":null,"by_key":{"a/b~c":{"sku":"","qty":0},"z":null}}`,
		`{"source":"web","id":1,"name":"a","NAME":"b","note":null}`,
		`{"source":"web","id":1,"name":"a","note":null,"by_key":{"a":{"sku":"","qty":1},"b":{"sku":"x","qty":0}}}`,
		`{"source":"web","id":1,"name":"a","note":null,"secret":"hunter2"}`,
		`{"source":"web","id":1,"name":"a","note":null,"lines":[{"sku":"A","qty":1,"pin":1}]}`,
		`{"source":"web","id":1,"name":"a","note":null,"lines":[null,{"qty":"2"}]}`,
		`{"id":1e3,"ratio":1e400}`, `null`, `[]`, `{"id":1}{}`, ``,
	} {
		f.Add([]byte(seed))
	}
	v := fuzzValidator()
	f.Fuzz(func(t *testing.T, data []byte) {
		checkDoc(t, v, func() (FuzzDoc, error) { return validate.Parse[FuzzDoc](v, data) })
	})
}

func FuzzParseXML(f *testing.F) {
	for _, seed := range []string{
		`<doc id="7" note=""><source>web</source><NAME>ann</NAME><tags>x</tags><tags>y</tags>` +
			`<lines sku="A1" qty="2"/><by_key><k><sku>B</sku><qty>1</qty></k></by_key>` +
			`<ratio>0.5</ratio><at>2026-12-21T10:00:00Z</at></doc>`,
		`<doc><source>web</source><id>1</id><name>a</name><tags/></doc>`,
		`<doc><source>web</source><id>1</id><name>a</name><name>b</name></doc>`,
		`<doc><source>web</source><id>x</id><name>a</name><secret>s</secret></doc>`,
		`<doc id="1">text<source>web</source></doc>`,
		`<doc><source>web</source><id>1</id><name>a</name><by_key><k9 sku="x">text</k9></by_key></doc>`,
		`<!DOCTYPE doc [<!ENTITY a "a">]><doc>&a;</doc>`,
		`<a/><b/>`, `<doc xmlns="urn:x" xmlns:p="urn:p" p:id="1"/>`, ``,
	} {
		f.Add([]byte(seed))
	}
	v := fuzzValidator()
	f.Fuzz(func(t *testing.T, data []byte) {
		checkDoc(t, v, func() (FuzzDoc, error) { return validate.ParseXML[FuzzDoc](v, data) })
	})
}

func FuzzParseYAML(f *testing.F) {
	for _, seed := range []string{
		fuzzJSON,
		"source: web\nid: 7\nName: ann\nnote: ~\ntags: [x]\nat: 2026-12-21T10:00:00Z\nby_key: {k: {sku: B, qty: 1}}\n",
		"source: web\nid: 7.0\nname: no\nnote: !!binary aGk=\n",
		"source: &s web\nid: 1\nname: *s\nnote: null\n<<: {ratio: 1}\n",
		"a: &a [x, x]\nb: &b [*a, *a]\nc: [*b, *b]\n",
		"id: 1\nid: 2\n", "---\nid: 1\n---\nid: 2\n", "",
	} {
		f.Add([]byte(seed))
	}
	v := fuzzValidator()
	f.Fuzz(func(t *testing.T, data []byte) {
		checkDoc(t, v, func() (FuzzDoc, error) { return yaml.Parse[FuzzDoc](v, data) })
	})
}

func FuzzParseTOML(f *testing.F) {
	for _, seed := range []string{
		"source = \"web\"\nid = 7\nNAME = \"ann\"\ntags = [\"x\"]\nratio = 0.5\nat = 2026-12-21T10:00:00Z\n" +
			"[[lines]]\nsku = \"A1\"\nqty = 2\n[by_key.k]\nsku = \"B\"\nqty = 1\n",
		"source = \"web\"\nid = 7.0\nname = \"a\"\nat = 2026-12-21\n",
		"id = 1\nid = 2\n", "id = inf\nratio = nan\n", "",
	} {
		f.Add([]byte(seed))
	}
	v := fuzzValidator()
	f.Fuzz(func(t *testing.T, data []byte) {
		checkDoc(t, v, func() (FuzzDoc, error) { return toml.Parse[FuzzDoc](v, data) })
	})
}

func FuzzParseTOON(f *testing.F) {
	for _, seed := range []string{
		"source: web\nid: 7\nNAME: ann\nnote: null\ntags[1]: x\nratio: 0.5\nat: 2026-12-21T10:00:00Z\n" +
			"lines[1]{sku,qty}:\n  A1,2\nby_key:\n  k:\n    sku: B\n    qty: 1\n",
		"source: web\nid: 9007199254740993\nname: a\nnote: null\n",
		"tags[2]: x\n", "id: 1\nid: 2\n", "",
	} {
		f.Add([]byte(seed))
	}
	v := fuzzValidator()
	f.Fuzz(func(t *testing.T, data []byte) {
		checkDoc(t, v, func() (FuzzDoc, error) { return toon.Parse[FuzzDoc](v, data) })
	})
}

type fuzzInt struct {
	N int64 `json:"n"`
}

type fuzzFloat struct {
	F float64 `json:"f"`
}

type fuzzFloat32 struct {
	F float32 `json:"f"`
}

// FuzzNumbers holds the number rules: an int64 fills an integer field
// exactly; a float64 or float32 fills a float field exactly and never an
// integer one; and a TOON number fills an integer field only when it is whole
// and at most 2^53 - 1, past which a float64 may have rounded it.
func FuzzNumbers(f *testing.F) {
	for _, seed := range []struct {
		f float64
		n int64
	}{
		{8080, 8080},
		{0.5, -1},
		{math.Copysign(0, -1), 0},
		{1 << 53, 1<<53 - 1},
		{1<<53 + 2, 1 << 53},
		{math.MaxFloat64, math.MaxInt64},
		{math.SmallestNonzeroFloat64, math.MinInt64},
		{math.NaN(), 0},
		{math.Inf(-1), 0},
	} {
		f.Add(seed.f, seed.n)
	}
	v := fuzzValidator()
	const maxSafe = 1<<53 - 1
	f.Fuzz(func(t *testing.T, x float64, n int64) {
		finite := !math.IsNaN(x) && !math.IsInf(x, 0)
		if got, err := validate.ParseValue[fuzzFloat](v, map[string]any{"f": x}); finite != (err == nil) ||
			finite && math.Float64bits(got.F) != math.Float64bits(x) {
			t.Fatalf("float64 %v filled a float64 field as %v, %v", x, got.F, err)
		}
		x32 := float32(x)
		finite32 := !math.IsNaN(float64(x32)) && !math.IsInf(float64(x32), 0)
		if got, err := validate.ParseValue[fuzzFloat32](v, map[string]any{"f": x32}); finite32 != (err == nil) ||
			finite32 && math.Float32bits(got.F) != math.Float32bits(x32) {
			t.Fatalf("float32 %v filled a float32 field as %v, %v", x32, got.F, err)
		}
		for _, doc := range []any{x, x32} {
			if got, err := validate.ParseValue[fuzzInt](v, map[string]any{"n": doc}); err == nil {
				t.Fatalf("%T %v filled an integer field as %d", doc, doc, got.N)
			}
		}
		if got, err := validate.ParseValue[fuzzInt](v, map[string]any{"n": n}); err != nil || got.N != n {
			t.Fatalf("int64 %d filled an integer field as %d, %v", n, got.N, err)
		}

		safe := n >= -maxSafe && n <= maxSafe
		got, err := toon.Parse[fuzzInt](v, []byte("n: "+strconv.FormatInt(n, 10)+"\n"))
		if safe != (err == nil) || safe && got.N != n {
			t.Fatalf("TOON %d filled an integer field as %d, %v", n, got.N, err)
		}
		if finite {
			whole := math.Trunc(x) == x && math.Abs(x) <= maxSafe
			got, err := toon.Parse[fuzzInt](v, []byte("n: "+strconv.FormatFloat(x, 'f', -1, 64)+"\n"))
			if whole != (err == nil) || whole && got.N != int64(x) {
				t.Fatalf("TOON %v filled an integer field as %d, %v", x, got.N, err)
			}
		}
	})
}
