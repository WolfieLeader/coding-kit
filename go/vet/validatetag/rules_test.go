package validatetag

import (
	"encoding/json/v2"
	"go/ast"
	"go/parser"
	"go/token"
	"maps"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// TestRulesMatchValidator checks that rules holds exactly validator's
// built-in rules and aliases at validatorVersion, read from its source, and
// that go/validate requires that same version. A rule missing here would be
// taken for a typo of its neighbor.
func TestRulesMatchValidator(t *testing.T) {
	t.Parallel()

	module := validatorPath + "@" + validatorVersion
	out, err := exec.CommandContext(t.Context(), "go", "mod", "download", "-json", module).Output()
	if err != nil {
		t.Fatalf("go mod download %s: %v", module, err)
	}
	var dl struct {
		Dir string `json:"Dir"`
	}
	if err := json.Unmarshal(out, &dl); err != nil {
		t.Fatal(err)
	}
	file, err := parser.ParseFile(token.NewFileSet(), filepath.Join(dl.Dir, "baked_in.go"), nil, 0)
	if err != nil {
		t.Fatal(err)
	}

	want := map[string]bool{}
	ast.Inspect(file, func(n ast.Node) bool {
		spec, ok := n.(*ast.ValueSpec)
		if !ok || len(spec.Values) != 1 || (spec.Names[0].Name != "bakedInValidators" && spec.Names[0].Name != "bakedInAliases") {
			return true
		}
		for _, elt := range spec.Values[0].(*ast.CompositeLit).Elts { //nolint:forcetypeassert // both are map literals.
			key, _ := strconv.Unquote(elt.(*ast.KeyValueExpr).Key.(*ast.BasicLit).Value) //nolint:forcetypeassert // keys are string literals.
			want[key] = true
		}

		return false
	})
	if len(want) < 100 {
		t.Fatalf("read %d rules from %s: the source layout changed", len(want), dl.Dir)
	}
	for name := range want {
		if _, ok := rules[name]; !ok {
			t.Errorf("validator %s has rule %q; add it to rules", validatorVersion, name)
		}
	}
	for _, name := range slices.Sorted(maps.Keys(rules)) {
		if !want[name] {
			t.Errorf("rules has %q, which validator %s does not", name, validatorVersion)
		}
	}

	mod, err := os.ReadFile("../../validate/go.mod")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(mod), validatorPath+" "+validatorVersion+"\n") {
		t.Errorf("go/validate/go.mod does not require %s %s; move validatorVersion and rules with it", validatorPath, validatorVersion)
	}
}
