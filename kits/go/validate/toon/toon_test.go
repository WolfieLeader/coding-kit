package toon_test

import (
	"errors"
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
