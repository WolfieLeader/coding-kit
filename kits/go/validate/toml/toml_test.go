package toml_test

import (
	"errors"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/go-playground/validator/v10"

	"github.com/WolfieLeader/coding-kit/kits/go/validate"
	"github.com/WolfieLeader/coding-kit/kits/go/validate/toml"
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
	Servers []Server          `json:"servers" validate:"min=1,dive"`
	Labels  map[string]string `json:"labels,omitzero"`
}

const valid = `# a config
name = "api"
debug = false
since = 2026-12-21
started = 2026-12-21T10:00:00Z

[[servers]]
host = "a.example.com"
port = 8080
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
	got, err := toml.Parse[Config](v, []byte(valid))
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
		{"offset date-time with a space", edit(t, "2026-12-21T10:00:00Z", "2026-12-21 12:00:00+02:00"), nil},
		{"local date-time for a string", edit(t, "since = 2026-12-21", "since = 2026-12-21T10:00:00"), nil},
		{"table of labels", edit(t, "\n[[servers]]", "labels = {a = \"1\"}\n\n[[servers]]"), nil},
		{"local date for a time", edit(t, "2026-12-21T10:00:00Z", "2026-12-21"), []validate.Issue{{Path: "/started", Code: "invalid_type"}}},
		{"int for a string", edit(t, `name = "api"`, "name = 1"), []validate.Issue{{Path: "/name", Code: "invalid_type"}}},
		{"float for an int", edit(t, "8080", "8080.0"), []validate.Issue{{Path: "/servers/0/port", Code: "invalid_type"}}},
		{"not a number", edit(t, "8080", "nan"), []validate.Issue{{Path: "/servers/0/port", Code: "invalid_type"}}},
		{"missing bool", edit(t, "debug = false\n", ""), []validate.Issue{{Path: "/debug", Code: "required"}}},
		{"unknown key", edit(t, "debug = false", "debug = false\nadmin = true"), []validate.Issue{{Code: "unknown_key"}}},
		{"unknown key in a table", valid + "admin = true\n", []validate.Issue{{Path: "/servers/0", Code: "unknown_key"}}},
		{"rule on a list item", edit(t, "8080", "0"), []validate.Issue{{Path: "/servers/0/port", Code: "min", Param: "1"}}},
		{"empty list", edit(t, "\n[[servers]]\nhost = \"a.example.com\"\nport = 8080\n", "servers = []\n"), []validate.Issue{{Path: "/servers", Code: "min", Param: "1"}}},
		{"empty document", "", []validate.Issue{
			{Path: "/name", Code: "required"},
			{Path: "/debug", Code: "required"},
			{Path: "/since", Code: "required"},
			{Path: "/started", Code: "required"},
			{Path: "/servers", Code: "required"},
		}},
		{"repeated key", edit(t, "debug = false", "debug = false\ndebug = true"), []validate.Issue{{Code: "malformed"}}},
		{"syntax", "name = \n", []validate.Issue{{Code: "malformed"}}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			got, err := toml.Parse[Config](v, []byte(tt.doc))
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
