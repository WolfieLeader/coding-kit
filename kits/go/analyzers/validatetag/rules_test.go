package validatetag

import (
	"encoding/json/v2"
	"errors"
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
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
// that kits/go/validate requires that same version. A rule missing here would be
// taken for a typo of its neighbor.
func TestRulesMatchValidator(t *testing.T) {
	t.Parallel()

	dir := validatorSource(t)
	file, err := parser.ParseFile(token.NewFileSet(), filepath.Join(dir, "baked_in.go"), nil, 0)
	if err != nil {
		t.Fatal(err)
	}

	want := map[string]bool{}
	ast.Inspect(file, func(n ast.Node) bool {
		spec, ok := n.(*ast.ValueSpec)
		if !ok || len(spec.Values) != 1 || (spec.Names[0].Name != "bakedInValidators" && spec.Names[0].Name != "bakedInAliases") {
			return true
		}
		for _, elt := range spec.Values[0].(*ast.CompositeLit).Elts { // both are map literals.
			key, _ := strconv.Unquote(elt.(*ast.KeyValueExpr).Key.(*ast.BasicLit).Value) // keys are string literals.
			want[key] = true
		}

		return false
	})
	if len(want) < 100 {
		t.Fatalf("read %d rules from %s: the source layout changed", len(want), dir)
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
	if errors.Is(err, fs.ErrNotExist) {
		return // a copy of the module outside the repository
	}
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(mod), validatorPath+" "+validatorVersion+"\n") {
		t.Errorf("kits/go/validate/go.mod does not require %s %s; move validatorVersion and rules with it", validatorPath, validatorVersion)
	}
}

// validatorSource finds validator's source at validatorVersion in the module
// cache, where testing kits/go/validate puts it, and downloads it only in CI or
// when KIT_ONLINE is set. CI tests each module on a runner of its own, with an
// empty cache, where a skip would pass for a check that ran.
func validatorSource(t *testing.T) string {
	t.Helper()

	offline := os.Getenv("KIT_ONLINE") == "" && os.Getenv("CI") == ""
	module := validatorPath + "@" + validatorVersion
	cmd := exec.CommandContext(t.Context(), "go", "mod", "download", "-json", module)
	if offline {
		cmd.Env = append(os.Environ(), "GOPROXY=off")
	}
	out, err := cmd.Output()
	if err != nil && offline {
		t.Skipf("%s is not in the module cache: run go test in kits/go/validate first, or set KIT_ONLINE=1", module)
	}
	if err != nil {
		t.Fatalf("go mod download %s: %v", module, err)
	}
	var dl struct {
		Dir string `json:"Dir"`
	}
	if err := json.Unmarshal(out, &dl); err != nil {
		t.Fatal(err)
	}

	return dl.Dir
}
