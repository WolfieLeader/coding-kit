package toon_test

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/go-playground/validator/v10"

	"github.com/WolfieLeader/coding-kit/kits/go/validate"
	"github.com/WolfieLeader/coding-kit/kits/go/validate/toon"
)

type Server struct {
	Host string `json:"host" validate:"hostname"`
	Port int    `json:"port" validate:"min=1,max=65535"`
}

type Config struct {
	ID      int64             `json:"id"`
	Name    string            `json:"name"`
	Debug   bool              `json:"debug"`
	Since   string            `json:"since"`
	Started time.Time         `json:"started"`
	Ratio   float64           `json:"ratio,omitzero"`
	Servers []Server          `json:"servers" validate:"min=1,dive"`
	Labels  map[string]string `json:"labels,omitzero"`
}

const valid = `id: 9007199254740991
name: api
debug: false
since: 2026-12-21
started: "2026-12-21T10:00:00Z"
servers[2]{host,port}:
  a.example.com,8080
  b.example.com,8081
`

func edit(t *testing.T, old, new string) string {
	t.Helper()
	if strings.Count(valid, old) != 1 {
		t.Fatalf("%q is not in the valid document exactly once", old)
	}

	return strings.Replace(valid, old, new, 1)
}

func TestParse(t *testing.T) {
	t.Parallel()

	v := validator.New(validator.WithRequiredStructEnabled())
	got, err := toon.Parse[Config](v, []byte(valid))
	if err != nil {
		t.Fatalf("valid document: %v", err)
	}
	if got.ID != 1<<53-1 || got.Since != "2026-12-21" || got.Servers[1].Port != 8081 {
		t.Fatalf("valid document decoded to %+v", got)
	}

	for _, tt := range []struct {
		name string
		doc  string
		want []validate.Issue
	}{
		{"whole number for a float", valid + "ratio: 2\n", nil},
		{"rounded number for a float", valid + "ratio: 9007199254740993\n", nil},
		{"nested labels", valid + "labels:\n  a: \"1\"\n", nil},
		{"rounded number for an integer", edit(t, "9007199254740991", "9007199254740993"), []validate.Issue{{Path: "/id", Code: "invalid_type"}}},
		{"fraction for an integer", edit(t, "9007199254740991", "7.5"), []validate.Issue{{Path: "/id", Code: "invalid_type"}}},
		{"number for a string", edit(t, "name: api", "name: 1"), []validate.Issue{{Path: "/name", Code: "invalid_type"}}},
		{"missing bool", edit(t, "debug: false\n", ""), []validate.Issue{{Path: "/debug", Code: "required"}}},
		{"null bool", edit(t, "debug: false", "debug: null"), []validate.Issue{{Path: "/debug", Code: "null"}}},
		{"unknown key", valid + "admin: true\n", []validate.Issue{{Code: "unknown_key"}}},
		{"rule on a row", edit(t, "8081", "0"), []validate.Issue{{Path: "/servers/1/port", Code: "min", Param: "1"}}},
		{"rows short of the length", edit(t, "servers[2]", "servers[3]"), []validate.Issue{{Code: "malformed"}}},
		{"repeated key", valid + "name: web\n", []validate.Issue{{Code: "malformed"}}},
		{"misaligned line", edit(t, "  b.example.com", "   b.example.com"), []validate.Issue{{Code: "malformed"}}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			got, err := toon.Parse[Config](v, []byte(tt.doc))
			if tt.want == nil {
				if err != nil {
					t.Fatalf("got %v, want no error", err)
				}

				return
			}
			verr, ok := errors.AsType[*validate.Error](err)
			if !ok || !slices.Equal(verr.Issues, tt.want) {
				t.Errorf("got %v, want %+v", err, tt.want)
			}
			if got.Name != "" || got.Servers != nil {
				t.Errorf("a failed Parse returned %+v, want the zero value", got)
			}
		})
	}
}

func TestPrecheckLimits(t *testing.T) {
	t.Parallel()

	v := validator.New(validator.WithRequiredStructEnabled())

	t.Run("deep nested header CPU bomb", func(t *testing.T) {
		t.Parallel()

		const depth = 8_000
		doc := "r[1]{" + strings.Repeat("a{", depth) + "x" + strings.Repeat("}", depth) + "}:\n  v\n"
		start := time.Now()
		_, err := toon.Parse[map[string]any](v, []byte(doc))
		took := time.Since(start)
		verr, ok := errors.AsType[*validate.Error](err)
		if !ok || !slices.Equal(verr.Issues, []validate.Issue{{Code: "malformed"}}) {
			t.Fatalf("got %v, want malformed", err)
		}
		if took > 200*time.Millisecond {
			t.Errorf("depth-%d header took %v, want < 200ms", depth, took)
		}
	})

	t.Run("declared length mismatch nesting bomb", func(t *testing.T) {
		t.Parallel()

		const depth = 50
		doc := "r[1]{" + strings.Repeat("a{", depth) + "x" + strings.Repeat("}", depth) + "}:" + strings.Repeat("\n  x", 10_000)
		start := time.Now()
		_, err := toon.Parse[map[string]any](v, []byte(doc))
		took := time.Since(start)
		verr, ok := errors.AsType[*validate.Error](err)
		if !ok || !slices.Equal(verr.Issues, []validate.Issue{{Code: "malformed"}}) {
			t.Fatalf("got %v, want malformed", err)
		}
		if took > 200*time.Millisecond {
			t.Errorf("declared-length mismatch bomb took %v, want < 200ms", took)
		}
	})

	t.Run("keyed tabular nesting bomb", func(t *testing.T) {
		t.Parallel()

		const depth = 200
		doc := "r[1000:]{" + strings.Repeat("a{", depth) + "x" + strings.Repeat("}", depth) + "}:" + strings.Repeat("\n  k:x", 1_000)
		_, err := toon.Parse[map[string]any](v, []byte(doc))
		verr, ok := errors.AsType[*validate.Error](err)
		if !ok || !slices.Equal(verr.Issues, []validate.Issue{{Code: "malformed"}}) {
			t.Fatalf("got %v, want malformed", err)
		}
	})

	t.Run("deep indentation bomb", func(t *testing.T) {
		t.Parallel()

		var b strings.Builder
		for i := range 200 {
			b.WriteString(strings.Repeat("  ", i))
			b.WriteString("a:\n")
		}
		_, err := toon.Parse[map[string]any](v, []byte(b.String()))
		verr, ok := errors.AsType[*validate.Error](err)
		if !ok || !slices.Equal(verr.Issues, []validate.Issue{{Code: "malformed"}}) {
			t.Fatalf("got %v, want malformed", err)
		}
	})

	t.Run("quoted braces and brackets stay valid", func(t *testing.T) {
		t.Parallel()

		type quoted struct {
			Key int `json:"a[10000]{b{c}}"`
		}
		got, err := toon.Parse[quoted](v, []byte("\"a[10000]{b{c}}\": 7\n"))
		if err != nil || got.Key != 7 {
			t.Fatalf("got %+v, %v; want Key=7", got, err)
		}
	})

	t.Run("valid nested, delimited and keyed tables pass precheck", func(t *testing.T) {
		t.Parallel()

		type addr struct {
			City string `json:"city"`
			Zip  string `json:"zip"`
		}
		type user struct {
			ID   int  `json:"id"`
			Addr addr `json:"addr"`
		}
		type doc struct {
			Users []user          `json:"users"`
			ByKey map[string]addr `json:"by_key"`
			Pipe  []addr          `json:"pipe"`
			Tab   []addr          `json:"tab"`
		}
		in := "users[2]{id,addr{\"city\",zip}}:\n  1,Haifa,\"100\"\n  2,Jaffa,\"200\"\n" +
			"by_key[1:]{city,zip}:\n  a: Haifa,\"100\"\n" +
			"pipe[1|]{city|zip}:\n  Haifa|\"100\"\n" +
			"tab[1\t]{city\tzip}:\n  Haifa\t\"100\"\n"
		got, err := toon.Parse[doc](v, []byte(in))
		if err != nil || len(got.Users) != 2 || got.Users[1].Addr.City != "Jaffa" || got.ByKey["a"].Zip != "100" || got.Pipe[0].City != "Haifa" || got.Tab[0].Zip != "100" {
			t.Fatalf("got %+v, %v", got, err)
		}
	})

	t.Run("list-item tabular nesting bomb and huge declared length", func(t *testing.T) {
		t.Parallel()

		listBomb := "items[1]:\n  - r[10000]{" + strings.Repeat("a{", 50) + "x" + strings.Repeat("}", 50) + "}:" + strings.Repeat("\n      x", 10_000)
		topDashBomb := "- a[1]{" + strings.Repeat("a{", 62) + "x" + strings.Repeat("}", 62) + "}:" + strings.Repeat("\n  x", 10_000)
		nestedDashBomb := "obj:\n  - a[1]{" + strings.Repeat("a{", 62) + "x" + strings.Repeat("}", 62) + "}:" + strings.Repeat("\n    x", 10_000)
		siblingAfterZero := "r[1]:\n  - a[0]{x}:\n    b[100000]{y," + strings.Repeat("a{", 62) + "x" + strings.Repeat("}", 62) + "}:" + strings.Repeat("\n      1,x", 10_000)
		keyedSiblingAfterZero := "r[1]:\n  - a[0:]{x}:\n    b[100000]{y," + strings.Repeat("a{", 62) + "x" + strings.Repeat("}", 62) + "}:" + strings.Repeat("\n      1,x", 10_000)
		for _, in := range []string{
			listBomb,
			topDashBomb,
			nestedDashBomb,
			siblingAfterZero,
			keyedSiblingAfterZero,
			"r[99999999999999999999999999]{a}:\n  x\n",
		} {
			start := time.Now()
			_, err := toon.Parse[map[string]any](v, []byte(in))
			verr, ok := errors.AsType[*validate.Error](err)
			if !ok || !slices.Equal(verr.Issues, []validate.Issue{{Code: "malformed"}}) {
				t.Errorf("got %v, want malformed", err)
			}
			if took := time.Since(start); took > 200*time.Millisecond {
				t.Errorf("bomb took %v, want < 200ms", took)
			}
		}
	})

	t.Run("items of every kind stay valid", func(t *testing.T) {
		t.Parallel()

		in := "r[4]:\n" +
			"  - a[0]{x}:\n    b[2]{y,z}:\n      1,2\n      3,4\n" + // no rows, then the item's next key
			"  - a[1]{x}:\n      1\n    tags[1]:\n      - k[1]{x}:\n          5\n" +
			"  - [1]:\n    - c[1:]{x}:\n        k: 6\n" +
			"  -\n" +
			"- a[1]{x}:\n  7\n" // a key named "- a", since nothing opened a list here
		got, err := toon.Parse[map[string]any](v, []byte(in))
		one := func(n int64) []any { return []any{map[string]any{"x": n}} }
		want := map[string]any{
			"r": []any{
				map[string]any{"a": []any{}, "b": []any{map[string]any{"y": int64(1), "z": int64(2)}, map[string]any{"y": int64(3), "z": int64(4)}}},
				map[string]any{"a": one(1), "tags": []any{map[string]any{"k": one(5)}}},
				[]any{map[string]any{"c": map[string]any{"k": map[string]any{"x": int64(6)}}}},
				map[string]any{},
			},
			"- a": one(7),
		}
		if err != nil || fmt.Sprint(got) != fmt.Sprint(want) {
			t.Fatalf("got %v, %v\nwant %v", got, err, want)
		}
	})

	t.Run("valid 40k multi-group nested table passes precheck", func(t *testing.T) {
		t.Parallel()

		type leafB struct {
			B int `json:"b"`
		}
		type leafD struct {
			D int `json:"d"`
		}
		type leafF struct {
			F int `json:"f"`
		}
		type row struct {
			A leafB `json:"a"`
			C leafD `json:"c"`
			E leafF `json:"e"`
		}
		type doc struct {
			R []row `json:"r"`
		}
		in := "r[40000]{a{b},c{d},e{f}}:" + strings.Repeat("\n  1,2,3", 40_000)
		got, err := toon.Parse[doc](v, []byte(in))
		if err != nil || len(got.R) != 40_000 || got.R[39_999].E.F != 3 {
			t.Fatalf("got %d rows, %v; want 40000 rows", len(got.R), err)
		}
	})
}
