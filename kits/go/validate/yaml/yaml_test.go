package yaml_test

import (
	"errors"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/go-playground/validator/v10"

	"github.com/WolfieLeader/coding-kit/kits/go/validate"
	"github.com/WolfieLeader/coding-kit/kits/go/validate/yaml"
)

type Server struct {
	Host string `json:"host" validate:"hostname"`
	Port int    `json:"port" validate:"min=1,max=65535"`
}

type Config struct {
	Name    string            `json:"name"`
	Debug   bool              `json:"debug"`
	Since   string            `json:"since"`
	Started time.Time         `json:"started"`
	Key     []byte            `json:"key,omitzero"`
	Servers []Server          `json:"servers" validate:"min=1,dive"`
	Labels  map[string]string `json:"labels,omitzero"`
}

const valid = `# a config
name: api
debug: false
since: 2026-12-21
started: 2026-12-21T10:00:00Z
servers:
  - host: a.example.com
    port: 8080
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
	got, err := yaml.Parse[Config](v, []byte(valid))
	if err != nil {
		t.Fatalf("valid document: %v", err)
	}
	if got.Since != "2026-12-21" || !got.Started.Equal(time.Date(2026, 12, 21, 10, 0, 0, 0, time.UTC)) || got.Servers[0].Port != 8080 {
		t.Fatalf("valid document decoded to %+v", got)
	}

	for _, tt := range []struct {
		name string
		doc  string
		want []validate.Issue
	}{
		{"hex int", edit(t, "8080", "0x1F90"), nil},
		{"keys of any scalar", valid + "labels: {true: a, 1: b, null: c}\n", nil},
		{"binary stays base64", valid + "key: !!binary aGk=\n", nil},
		{"anchor and merge", edit(t, "servers:\n  - host: a.example.com\n    port: 8080\n",
			"servers:\n  - &s {host: a.example.com, port: 8080}\n  - <<: *s\n    port: 8081\n"), nil},
		{"no is a string", edit(t, "debug: false", "debug: no"), []validate.Issue{{Path: "/debug", Code: "invalid_type"}}},
		{"float for an int", edit(t, "8080", "8080.0"), []validate.Issue{{Path: "/servers/0/port", Code: "invalid_type"}}},
		{"int for a string", edit(t, "name: api", "name: 1"), []validate.Issue{{Path: "/name", Code: "invalid_type"}}},
		{"date for a time", edit(t, "started: 2026-12-21T10:00:00Z", "started: 2026-12-21"), []validate.Issue{{Path: "/started", Code: "invalid_type"}}},
		{"missing bool", edit(t, "debug: false\n", ""), []validate.Issue{{Path: "/debug", Code: "required"}}},
		{"null bool", edit(t, "debug: false", "debug: ~"), []validate.Issue{{Path: "/debug", Code: "null"}}},
		{"unknown key", valid + "admin: true\n", []validate.Issue{{Code: "unknown_key"}}},
		{"rule on a list item", edit(t, "8080", "0"), []validate.Issue{{Path: "/servers/0/port", Code: "min", Param: "1"}}},
		{"not a number", edit(t, "8080", ".nan"), []validate.Issue{{Path: "/servers/0/port", Code: "invalid_type"}}},
		{"repeated key", valid + "name: web\n", []validate.Issue{{Code: "malformed"}}},
		{"key repeated as an int", valid + "labels: {1: a, \"1\": b}\n", []validate.Issue{{Code: "malformed"}}},
		{"key repeated as an anchor", valid + "labels: {&a x: 1, *a : a, *a : b}\n", []validate.Issue{{Code: "malformed"}}},
		{"key repeated through an alias", valid + "labels: {&a role: user, *a : admin}\n", []validate.Issue{{Code: "malformed"}}},
		{"merge repeated", valid + "x: &x {}\nlabels: {<<: *x, <<: *x}\n", []validate.Issue{{Code: "malformed"}}},
		{"two documents", valid + "---\nname: web\n", []validate.Issue{{Code: "malformed"}}},
		{"empty", "", []validate.Issue{{Code: "malformed"}}},
		{"syntax", "name: [api\n", []validate.Issue{{Code: "malformed"}}},
		{"alias bomb", "a: &a [x,x,x,x,x,x,x,x,x]\nb: &b [*a,*a,*a,*a,*a,*a,*a,*a,*a]\nc: &c [*b,*b,*b,*b,*b,*b,*b,*b,*b]\n" +
			"d: &d [*c,*c,*c,*c,*c,*c,*c,*c,*c]\ne: &e [*d,*d,*d,*d,*d,*d,*d,*d,*d]\nf: &f [*e,*e,*e,*e,*e,*e,*e,*e,*e]\n" +
			"g: &g [*f,*f,*f,*f,*f,*f,*f,*f,*f]\nh: &h [*g,*g,*g,*g,*g,*g,*g,*g,*g]\n", []validate.Issue{{Code: "malformed"}}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			got, err := yaml.Parse[Config](v, []byte(tt.doc))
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

// TestManyKeys holds the search for a repeated key to one look at each: comparing all pairs took 27
// seconds here.
func TestManyKeys(t *testing.T) {
	t.Parallel()

	const n = 100_000
	var doc strings.Builder
	for i := range n {
		doc.WriteString(strconv.FormatInt(int64(i), 36) + ": 1\n")
	}
	start := time.Now()
	got, err := yaml.Parse[map[string]int](validator.New(), []byte(doc.String()))
	if took := time.Since(start); err != nil || len(got) != n || took > time.Minute {
		t.Errorf("%d keys: got %d in %v, %v", n, len(got), took, err)
	}
}

// Only a mapping has keys: every other item of a list is none.
func TestList(t *testing.T) {
	t.Parallel()

	v := validator.New()
	if got, err := yaml.Parse[[]int](v, []byte("[1, 2, 3]")); err != nil || !slices.Equal(got, []int{1, 2, 3}) {
		t.Errorf("numbers: got %v, %v", got, err)
	}
	if got, err := yaml.Parse[[]string](v, []byte("[a, b, a]")); err != nil || !slices.Equal(got, []string{"a", "b", "a"}) {
		t.Errorf("an item twice: got %q, %v", got, err)
	}
}
