package validate_test

import (
	"runtime"
	"strings"
	"testing"

	"github.com/go-playground/validator/v10"

	"github.com/WolfieLeader/coding-kit/kits/go/validate"
	"github.com/WolfieLeader/coding-kit/kits/go/validate/toml"
	"github.com/WolfieLeader/coding-kit/kits/go/validate/yaml"
)

// Tree nests as deep as the client likes, under names of its own (Kids) and the client's (Named).
type Tree struct {
	Kids  []Tree          `json:"kids,omitzero"`
	Named map[string]Tree `json:"named,omitzero" validate:"dive"`
	Tags  []string        `json:"tags,omitzero"  validate:"dive,min=1"`
}

// TestMemory holds a document's cost to its size: a body under MaxBody that nests deep, or repeats
// one long value through aliases, must not fill the server's memory. It runs alone, because it
// counts what the whole process allocates.
func TestMemory(t *testing.T) { //nolint:paralleltest // it counts the process's allocations.
	v := validator.New(validator.WithRequiredStructEnabled())
	nest := func(open, end string, size int) string {
		n := size / len(open+end)

		return strings.Repeat(open, n) + strings.Repeat(end, n)
	}
	long := strings.Repeat("a", 45)
	xml := func(doc string) error { _, err := validate.ParseXML[Tree](v, []byte(doc)); return err }
	json := func(doc string) error { _, err := validate.Parse[Tree](v, []byte(doc)); return err }
	inYAML := func(doc string) error { _, err := yaml.Parse[Tree](v, []byte(doc)); return err }
	inTOML := func(doc string) error { _, err := toml.Parse[Tree](v, []byte(doc)); return err }

	for _, tt := range []struct {
		name  string
		parse func(string) error
		doc   string
	}{
		{"XML of unknown names", xml, "<r>" + nest("<"+long+">", "</"+long+">", 900_000) + "</r>"},
		{"XML of map keys", xml, "<r>" + nest("<named><"+long+">", "</"+long+"></named>", 600_000) + "</r>"},
		{"JSON of map keys", json, strings.Repeat(`{"named":{"`+long+`":`, 4_900) + "{}" + strings.Repeat("}}", 4_900)},
		{"JSON of lists", json, strings.Repeat(`{"kids":[`, 4_900) + "{}" + strings.Repeat("]}", 4_900)},
		{"JSON of rule failures under one long key", json, `{"named":{"` + strings.Repeat("k", 500_000) + `":{"tags":[` +
			strings.TrimSuffix(strings.Repeat(`"",`, 5_000), ",") + `]}}}`},
		{"YAML aliases of one long string", inYAML, "a: &a " + strings.Repeat("A", 500_000) + "\nb: [" + strings.Repeat("*a,", 2_000) + "]\n"},
		{"TOML tables", inTOML, "[" + strings.TrimSuffix(strings.Repeat("named.k.", 1_000), ".") + "]\n"},
	} {
		t.Run(tt.name, func(t *testing.T) { //nolint:paralleltest // as above.
			var before, after runtime.MemStats
			runtime.ReadMemStats(&before)
			err := tt.parse(tt.doc)
			runtime.ReadMemStats(&after)
			used := after.TotalAlloc - before.TotalAlloc
			t.Logf("%d KB in, %d MB allocated: %.80v", len(tt.doc)>>10, used>>20, err)
			if used > 100<<20 {
				t.Errorf("%d KB of input allocated %d MB", len(tt.doc)>>10, used>>20)
			}
		})
	}
}
