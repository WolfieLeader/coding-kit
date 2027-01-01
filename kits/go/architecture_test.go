package kit

import (
	"maps"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

const architectureTemplate = "templates/architecture/architecture_test.go.tmpl"

// A module whose packages are where the template's policy wants them.
var layered = map[string]string{
	"go.mod":                         "module example.com/app // the app\n\ngo 1.27.0\n",
	"cmd/app/doc.go":                 "// Package main runs the app.\npackage main\n",
	"cmd/app/main.go":                "package main\n\nimport (\n\t_ \"example.com/app/internal/slices/billing\"\n\t_ \"example.com/app/internal/slices/orders\"\n)\n\nfunc main() {}\n",
	"internal/platform/log/doc.go":   "// Package log logs.\npackage log\n",
	"internal/slices/billing/doc.go": "// Package billing charges.\npackage billing\n",
	"internal/slices/orders/doc.go":  "// Package orders sells.\npackage orders\n\nimport _ \"example.com/app/internal/platform/log\"\n",
}

const billing = "import _ \"example.com/app/internal/slices/billing\"\n"

// writeLayered writes the module, the template and the given files, and
// returns the folder. Each pair in edit replaces a text of the template.
func writeLayered(t *testing.T, files map[string]string, edit ...string) string {
	t.Helper()

	template, err := os.ReadFile(architectureTemplate)
	if err != nil {
		t.Fatalf("read the template: %v", err)
	}

	for i := 0; i < len(edit); i += 2 {
		if !strings.Contains(string(template), edit[i]) {
			t.Fatalf("the template doesn't have %q", edit[i])
		}
	}

	all := maps.Clone(layered)
	all["architecture_test.go"] = strings.NewReplacer(edit...).Replace(string(template))
	maps.Copy(all, files)

	dir := t.TempDir()

	for name, content := range all {
		writeFile(t, filepath.Join(dir, name), content)
	}

	return dir
}

func writeFile(t *testing.T, name, content string) {
	t.Helper()

	if err := os.MkdirAll(filepath.Dir(name), 0o750); err != nil {
		t.Fatalf("make the folder: %v", err)
	}

	if err := os.WriteFile(name, []byte(content), 0o600); err != nil {
		t.Fatalf("write the file: %v", err)
	}
}

// goTest runs the copied template and returns what it prints.
func goTest(t *testing.T, dir string) (said string, ok bool) {
	t.Helper()

	cmd := exec.CommandContext(t.Context(), "go", "test", ".")
	cmd.Dir = dir

	out, err := cmd.CombinedOutput()

	return string(out), err == nil
}

func TestArchitectureTemplate(t *testing.T) {
	t.Parallel()

	const edges = "edges:   []edge{\n"

	tests := map[string]struct {
		files map[string]string
		edit  []string
		// want is what the test must print, and "" means that it passes.
		want string
	}{
		"a clean module": {},
		"a module that imports another": {
			files: map[string]string{"internal/slices/orders/order.go": "package orders\n\n" + billing},
			want:  "internal/slices/orders/order.go:3:10: internal/slices/orders may not import internal/slices/billing: move",
		},
		"a test that imports another module": {
			files: map[string]string{"internal/slices/orders/order_test.go": "package orders_test\n\n" + billing},
			want:  "internal/slices/orders/order_test.go:3:10: internal/slices/orders may not import",
		},
		"a file behind a build tag": {
			files: map[string]string{"internal/slices/orders/order.go": "//go:build integration\n\npackage orders\n\n" + billing},
			want:  "internal/slices/orders/order.go:5:10: internal/slices/orders may not import",
		},
		"shared code that imports a module": {
			files: map[string]string{"internal/platform/log/bus.go": "package log\n\n" + billing},
			want:  "internal/platform/log/bus.go:3:10: shared code may not import the module internal/slices/billing: pass in",
		},
		"an edge": {
			files: map[string]string{"internal/slices/orders/order.go": "package orders\n\n" + billing},
			edit:  []string{edges, edges + "{from: \"internal/slices/orders\", to: \"internal/slices/billing\", why: \"An order holds funds.\"},\n"},
		},
		"an edge without a reason": {
			files: map[string]string{"internal/slices/orders/order.go": "package orders\n\n" + billing},
			edit:  []string{edges, edges + "{from: \"internal/slices/orders\", to: \"internal/slices/billing\"},\n"},
			want:  "the edge from internal/slices/orders to internal/slices/billing doesn't say why",
		},
		"an edge that nothing uses": {
			edit: []string{edges, edges + "{from: \"internal/slices/orders\", to: \"internal/slices/billing\", why: \"An order holds funds.\"},\n"},
			want: "nothing uses the edge from internal/slices/orders to internal/slices/billing: remove it",
		},
		"a package in no declared folder": {
			files: map[string]string{"internal/slices/orders/store/doc.go": "// Package store stores.\npackage store\n"},
			want:  "internal/slices/orders/store: no package may be here",
		},
		"a package without doc.go": {
			files: map[string]string{"internal/platform/clock/clock.go": "// Package clock tells the time.\npackage clock\n"},
			want:  "internal/platform/clock: put the package comment in doc.go",
		},
		"a pattern that matches nothing": {
			edit: []string{"modules: []string{\"internal/slices/*\"}", "modules: []string{\"internal/slice/*\"}"},
			want: "\"internal/slice/*\" matches no package",
		},
		"code that isn't in the module": {
			files: map[string]string{
				"internal/slices/orders/testdata/a.go": "package a\n\n" + billing,
				"node_modules/flatted/golang/a.go":     "package a\n",
				"tools/go.mod":                         "module example.com/app/tools\n",
				"tools/a.go":                           "package tools\n",
				"internal/slices/orders/_old.go":       "package orders\n\n" + billing,
			},
		},
	}

	for name, tt := range tests {
		t.Run(name, func(t *testing.T) {
			t.Parallel()

			said, ok := goTest(t, writeLayered(t, tt.files, tt.edit...))
			if ok != (tt.want == "") || !strings.Contains(said, tt.want) {
				t.Errorf("passes: %t, want in its output: %q\n%s", ok, tt.want, said)
			}
		})
	}
}

// TestArchitectureTemplateIsNotCached fails when `go test` answers with the
// pass it saw before an import was added.
func TestArchitectureTemplateIsNotCached(t *testing.T) {
	t.Parallel()

	dir := writeLayered(t, nil)
	if said, ok := goTest(t, dir); !ok {
		t.Fatalf("the clean module fails:\n%s", said)
	}

	writeFile(t, filepath.Join(dir, "internal", "slices", "orders", "order.go"), "package orders\n\n"+billing)

	if said, ok := goTest(t, dir); ok {
		t.Errorf("a new import between modules passes:\n%s", said)
	}
}

// TestArchitectureTemplateIsLintClean fails when a repository that copies the
// template has to change it to pass the profile it copies too.
func TestArchitectureTemplateIsLintClean(t *testing.T) {
	config, err := filepath.Abs(ProfilePath("service"))
	if err != nil {
		t.Fatalf("resolve the configuration: %v", err)
	}

	if said := golangciLint(t, writeLayered(t, nil), "run", "--allow-parallel-runners", "--config", config, "."); len(said) > 0 && !strings.HasPrefix(string(said), "0 issues") {
		t.Errorf("golangci-lint reports the template:\n%s", said)
	}
}
