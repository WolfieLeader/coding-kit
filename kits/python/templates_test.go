package python

import (
	"errors"
	"io/fs"
	"maps"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

const architecture = "tests/test_architecture.py"

// starter reads templates/app and the architecture test, as a project copies them.
func starter(t *testing.T) map[string]string {
	t.Helper()

	files := map[string]string{architecture: read(t, "templates/test_architecture.py")}

	err := filepath.WalkDir("templates/app", func(name string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}

		if entry.IsDir() && strings.ContainsAny(entry.Name()[:1], "._") {
			return fs.SkipDir // a virtual environment or a cache of somebody who ran it here
		}

		if entry.Type().IsRegular() {
			files[strings.TrimPrefix(filepath.ToSlash(name), "templates/app/")] = read(t, name)
		}

		return nil
	})
	if err != nil {
		t.Fatal(err)
	}

	return files
}

// TestStarter: the starter has the service profile as it is rendered, and the
// kit's own tools report nothing in it. `sh kits/python/test-app.sh` runs its
// tests, and ty with its real packages.
func TestStarter(t *testing.T) {
	t.Parallel()

	files := starter(t)
	if !strings.HasSuffix(files["pyproject.toml"], "\n"+read(t, ProfilePath("service"))) {
		t.Error("templates/app/pyproject.toml doesn't end with profiles/service.pyproject.toml: run `go run ./cmd/render` in kits/python")
	}

	dir := t.TempDir()
	write(t, dir, files)
	compare(t, append(ruff(t, dir), opengrep(t, dir)...), nil)

	if out := run(t, dir, "ruff", "format", "--no-cache", "--diff", "."); len(out) > 0 {
		t.Errorf("ruff format would change the starter:\n%s", out)
	}
}

// runArchitecture runs the copied architecture test without pytest and returns what it prints.
func runArchitecture(t *testing.T, files map[string]string) (said string, ok bool) {
	t.Helper()

	dir := t.TempDir()
	write(t, dir, files)

	cmd := exec.CommandContext(t.Context(), "python3", architecture)
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()

	var exit *exec.ExitError
	if err != nil && !errors.As(err, &exit) {
		t.Fatal(err)
	}

	return string(out), err == nil
}

func TestArchitectureTemplate(t *testing.T) {
	t.Parallel()

	const (
		orders  = "src/app/modules/orders/order.py"
		noEdges = "    # Edge(\"app/modules/orders\", \"app/modules/billing\", \"An order reserves funds first.\"),\n"
		edge    = "    Edge(\"app/modules/orders\", \"app/modules/billing\", \"An order reserves funds first.\"),\n"
		refused = "app/modules/orders may not import app/modules/billing: move what both need"
	)

	for name, tt := range map[string]struct {
		files map[string]string
		edit  []string
		// want is what the test must print, and "" means that it passes.
		want string
	}{
		"the layout of the policy": {},
		"a module that imports another": {
			files: map[string]string{orders: "import json\n\nfrom app.modules.billing.funds import reserve\n"},
			want:  "app/modules/orders/order.py:3: " + refused,
		},
		"the folder of another module": {
			files: map[string]string{orders: "from app.modules import billing\n"},
			want:  "app/modules/orders/order.py:1: " + refused,
		},
		"an import of the whole name": {
			files: map[string]string{orders: "import app.modules.billing.funds as funds\n"},
			want:  "app/modules/orders/order.py:1: " + refused,
		},
		"a relative import": {
			files: map[string]string{orders: "from ..billing import funds\n"},
			want:  "app/modules/orders/order.py:1: " + refused,
		},
		"a relative import of the folder": {
			files: map[string]string{orders: "from .. import billing\n"},
			want:  "app/modules/orders/order.py:1: " + refused,
		},
		"an import inside a function": {
			files: map[string]string{orders: "def pay() -> None:\n    from app.modules.billing import funds\n"},
			want:  "app/modules/orders/order.py:2: " + refused,
		},
		"an import for the type checker": {
			files: map[string]string{orders: "from typing import TYPE_CHECKING\n\nif TYPE_CHECKING:\n    from app.modules.billing import funds\n"},
			want:  "app/modules/orders/order.py:4: " + refused,
		},
		"a module that imports itself and shared code": {
			files: map[string]string{orders: "from app.modules.orders.routes import show\nfrom app.shared import clock\nfrom . import routes\nimport app_modules\n"},
		},
		"shared code that imports a module": {
			files: map[string]string{"src/app/shared/bus.py": "from app.modules.orders import routes\n"},
			want:  "app/shared/bus.py:1: shared code may not import the module app/modules/orders: pass in what it needs",
		},
		"an edge": {
			files: map[string]string{orders: "from app.modules.billing import funds\n"},
			edit:  []string{noEdges, edge},
		},
		"an edge the other way": {
			files: map[string]string{
				orders:                             "from app.modules.billing import funds\n",
				"src/app/modules/billing/funds.py": "from app.modules.orders import order\n",
			},
			edit: []string{noEdges, edge},
			want: "app/modules/billing/funds.py:1: app/modules/billing may not import app/modules/orders",
		},
		"an edge without a reason": {
			files: map[string]string{orders: "from app.modules.billing import funds\n"},
			edit:  []string{noEdges, strings.Replace(edge, "An order reserves funds first.", " ", 1)},
			want:  "the edge from app/modules/orders to app/modules/billing doesn't say why",
		},
		"an edge that nothing uses": {
			edit: []string{noEdges, edge},
			want: "nothing uses the edge from app/modules/orders to app/modules/billing: remove it",
		},
		"code in no declared folder": {
			files: map[string]string{"src/app/modules/orders/store/rows.py": "ROWS = 1\n"},
			want:  "app/modules/orders/store: no code may be here",
		},
		"code beside the modules": {
			files: map[string]string{"src/app/modules/__init__.py": "\"\"\"The modules.\"\"\"\n\nCOUNT = 2\n"},
			want:  "app/modules: no code may be here",
		},
		"a folder that says what it is for": {
			files: map[string]string{"src/app/modules/__init__.py": "\"\"\"The modules.\"\"\"\n", "src/app/modules/orders/store/__init__.py": ""},
		},
		"a pattern that matches nothing": {
			edit: []string{"MODULES: Sequence[str] = (\"app/modules/*\",)", "MODULES: Sequence[str] = (\"app/module/*\",)"},
			want: "\"app/module/*\" matches no folder: correct it",
		},
		"a source folder that holds nothing": {
			edit: []string{"/ \"src\"", "/ \"source\""},
			want: "holds no Python file: correct SOURCE",
		},
		"a file that is hidden": {
			files: map[string]string{"src/app/.cache/old.py": "from app.modules.billing import funds\n"},
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()

			template := read(t, "templates/test_architecture.py")
			for i := 0; i < len(tt.edit); i += 2 {
				if !strings.Contains(template, tt.edit[i]) {
					t.Fatalf("the template doesn't have %q", tt.edit[i])
				}
			}

			files := map[string]string{
				architecture:                       strings.NewReplacer(tt.edit...).Replace(template),
				"src/app/main.py":                  "from app.modules.billing import funds\nfrom app.modules.orders import routes\n",
				"src/app/shared/clock.py":          "import time\n",
				"src/app/modules/billing/funds.py": "from app.shared import clock\n",
				"src/app/modules/orders/routes.py": "def show() -> None: ...\n",
			}
			maps.Copy(files, tt.files)

			said, ok := runArchitecture(t, files)
			if ok != (tt.want == "") || !strings.Contains(said, tt.want) {
				t.Errorf("passes: %t, want in its output: %q\n%s", ok, tt.want, said)
			}
		})
	}
}

// TestStarterHoldsThePolicy: the starter's own folders pass the template as it is.
func TestStarterHoldsThePolicy(t *testing.T) {
	t.Parallel()

	if said, ok := runArchitecture(t, starter(t)); !ok {
		t.Error(said)
	}
}

// TestMakefileLeavesRoomForOtherWork reads how many targets templates/Makefile runs at once.
func TestMakefileLeavesRoomForOtherWork(t *testing.T) {
	t.Parallel()

	template, err := filepath.Abs("templates/Makefile")
	if err != nil {
		t.Fatal(err)
	}

	dir := t.TempDir()
	write(t, dir, map[string]string{"Makefile": "include " + template + "\nprint:\n\t@echo \"cpus=$(CPUS) jobs=$(JOBS)\"\n"})

	said := func(env ...string) string {
		cmd := exec.CommandContext(t.Context(), "make", "print")
		cmd.Dir = dir
		cmd.Env = append([]string{"PATH=" + os.Getenv("PATH")}, env...)

		out, err := cmd.Output()
		if err != nil {
			t.Fatal(err)
		}

		return string(out)
	}

	m := regexp.MustCompile(`^cpus=(\d+) jobs=2\n$`).FindStringSubmatch(said())
	if m == nil {
		t.Fatalf("on your computer make said %q, want two jobs", said())
	}

	if n, err := strconv.Atoi(m[1]); err != nil || n < 1 {
		t.Errorf("make counts %q cores", m[1])
	}

	if got := said("CI=true"); got != "cpus="+m[1]+" jobs="+m[1]+"\n" {
		t.Errorf("in CI make said %q, want one job for each core", got)
	}

	if got := said("JOBS=5"); !strings.HasSuffix(got, "jobs=5\n") {
		t.Errorf("with JOBS=5 make said %q", got)
	}
}
