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
		"a module that imports the modules package": {
			files: map[string]string{orders: "import app.modules\n"},
			want:  "app/modules/orders/order.py:1: app/modules/orders may not import app/modules",
		},
		"a module that imports modules from app": {
			files: map[string]string{orders: "from app import modules\n"},
			want:  "app/modules/orders/order.py:1: app/modules/orders may not import app/modules",
		},
		"shared code that imports the modules package": {
			files: map[string]string{"src/app/shared/bus.py": "import app.modules\n"},
			want:  "app/shared/bus.py:1: shared code may not import app/modules",
		},
		"a root that imports the modules package": {
			files: map[string]string{"src/app/main.py": "import app.modules\nfrom app.modules.billing import funds\nfrom app.modules.orders import routes\n"},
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
		"a nested subfolder inside a module": {
			files: map[string]string{"src/app/modules/orders/store/rows.py": "ROWS = 1\n"},
		},
		"a nested subfolder that imports another module": {
			files: map[string]string{"src/app/modules/orders/store/rows.py": "from app.modules.billing import funds\n"},
			want:  "app/modules/orders/store/rows.py:1: " + refused,
		},
		"code in no declared folder": {
			files: map[string]string{"src/app/extra/rows.py": "ROWS = 1\n"},
			want:  "app/extra: no code may be here",
		},
		"an empty non-init file in no declared folder": {
			files: map[string]string{"src/app/extra/empty.py": "\"\"\"Empty.\"\"\"\n"},
			want:  "app/extra: no code may be here",
		},
		"a relative import past the source root": {
			files: map[string]string{"src/app/shared/bus.py": "from .....modules import orders\n"},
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

// TestMakefileCodingKit verifies make coding-kit warns locally when the binary is missing
// and fails in CI instead of passing silently.
func TestMakefileCodingKit(t *testing.T) {
	t.Parallel()

	template, err := filepath.Abs("templates/Makefile")
	if err != nil {
		t.Fatal(err)
	}

	bin := t.TempDir()
	// Stub uv so `prepare` runs offline without touching PyPI.
	if err := os.WriteFile(filepath.Join(bin, "uv"), []byte("#!/bin/sh\nexit 0\n"), 0o700); err != nil {
		t.Fatal(err)
	}

	for _, tc := range []struct {
		name      string
		installed bool
		ci        bool
		want      string
		fails     bool
	}{
		{name: "missing locally warns and passes", want: "did NOT run"},
		{name: "missing in CI fails", ci: true, want: "not installed", fails: true},
		{name: "installed runs", installed: true, want: "ran coding-kit ."},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			dir := t.TempDir()
			if tc.installed {
				tool := filepath.Join(dir, ".venv", "bin", "coding-kit")
				if err := os.MkdirAll(filepath.Dir(tool), 0o700); err != nil {
					t.Fatal(err)
				}

				if err := os.WriteFile(tool, []byte("#!/bin/sh\necho \"ran coding-kit $*\"\n"), 0o700); err != nil {
					t.Fatal(err)
				}
			}

			cmd := exec.CommandContext(t.Context(), "make", "-s", "-f", template, "coding-kit")
			cmd.Dir = dir

			env := []string{"PATH=" + bin + ":" + os.Getenv("PATH"), "HOME=" + dir}
			if tc.ci {
				env = append(env, "CI=1")
			}

			cmd.Env = env

			out, err := cmd.CombinedOutput()
			if (err != nil) != tc.fails || !strings.Contains(string(out), tc.want) {
				t.Errorf("make coding-kit: err=%v (want fails=%t), want %q in\n%s", err, tc.fails, tc.want, out)
			}
		})
	}
}

// TestMakefileZizmor verifies make zizmor runs at auditor persona with --no-ignores
// and filters through scripts/check-workflows.ts when present, catching inline-suppressed vulnerabilities.
func TestMakefileZizmor(t *testing.T) {
	t.Parallel()

	template, err := filepath.Abs("templates/Makefile")
	if err != nil {
		t.Fatal(err)
	}

	actions := filepath.Join("..", "github-actions")
	checkWorkflows := read(t, filepath.Join(actions, "scripts", "check-workflows.ts"))
	cleanPedantic := read(t, filepath.Join(actions, "testdata", "fixtures", "clean", "superfluous-actions.pedantic.yml"))
	lowConcurrency := read(t, filepath.Join(actions, "testdata", "fixtures", "flagged", "concurrency-limits.yml"))
	inlineIgnored := strings.Join([]string{
		"name: Check",
		"on:",
		"  pull_request:",
		"permissions: {}",
		"jobs:",
		"  check:",
		"    runs-on: ubuntu-24.04",
		"    permissions:",
		"      contents: read",
		"    steps:",
		"      - uses: actions/checkout@v4 # zizmor: ignore[unpinned-uses]",
		"        with:",
		"          persist-credentials: false",
		`      - run: echo "${{ github.event.pull_request.title }}" # zizmor: ignore[template-injection]`,
		"",
	}, "\n")

	for _, tc := range []struct {
		name     string
		workflow string
		config   map[string]string
		script   bool
		want     []string
		fails    bool
	}{
		{name: "clean pedantic without script", workflow: cleanPedantic},
		{name: "clean pedantic with script", workflow: cleanPedantic, script: true},
		{
			name:     "inline ignored injection and unpinned action fail without script",
			workflow: inlineIgnored,
			want:     []string{"template-injection", "unpinned-uses"},
			fails:    true,
		},
		{
			name:     "inline ignored injection and unpinned action fail with script",
			workflow: inlineIgnored,
			script:   true,
			want:     []string{"template-injection:", "unpinned-uses:"},
			fails:    true,
		},
		{
			name:     "kit pedantic audit fails with script",
			workflow: lowConcurrency,
			script:   true,
			want:     []string{"concurrency-limits:"},
			fails:    true,
		},
		{
			name:     "root zizmor.yml is passed via --config",
			workflow: cleanPedantic,
			config:   map[string]string{"zizmor.yml": "rules: ["},
			script:   true,
			want:     []string{"--zizmor reads the JSON"},
			fails:    true,
		},
		{
			name:     ".github/zizmor.yml is passed via --config",
			workflow: cleanPedantic,
			config:   map[string]string{".github/zizmor.yml": "rules: ["},
			fails:    true,
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			dir := t.TempDir()
			files := map[string]string{".github/workflows/ci.yml": tc.workflow}
			if tc.script {
				files["scripts/check-workflows.ts"] = checkWorkflows
			}

			maps.Copy(files, tc.config)
			write(t, dir, files)

			cmd := exec.CommandContext(t.Context(), "make", "-s", "-f", template, "zizmor")
			cmd.Dir = dir
			cmd.Env = []string{"PATH=" + os.Getenv("PATH"), "HOME=" + dir}

			out, err := cmd.CombinedOutput()
			if (err != nil) != tc.fails {
				t.Errorf("make zizmor: err=%v, want fails=%t\n%s", err, tc.fails, out)
			}

			for _, want := range tc.want {
				if !strings.Contains(string(out), want) {
					t.Errorf("make zizmor output missing %q:\n%s", want, out)
				}
			}
		})
	}
}

// TestMakefileDockerGate verifies make docker runs both hadolint and scripts/check-docker.ts,
// catching FROM debian:latest + USER root even when .hadolint.yaml turns off DL3002/DL3006/DL3007.
func TestMakefileDockerGate(t *testing.T) {
	t.Parallel()

	template, err := filepath.Abs("templates/Makefile")
	if err != nil {
		t.Fatal(err)
	}

	dockerKit := filepath.Join("..", "docker")
	hadolintCfg := read(t, filepath.Join(dockerKit, ".hadolint.yaml"))
	checkDocker := read(t, filepath.Join(dockerKit, "scripts", "check-docker.ts"))
	cleanDockerfile := read(t, filepath.Join(dockerKit, "templates", "python.Dockerfile"))
	cleanIgnore := read(t, filepath.Join(dockerKit, "templates", "python.Dockerfile.dockerignore"))
	pinned := "FROM debian:13@sha256:" + strings.Repeat("0", 64) + "\n"
	commentOnlyCfg := "ignored:\n  # DL3006 stays on here\n  - DL3008\n"
	crlfSplitCfg := "ignored:\r\n  - DL3006\r\n"
	inlineSplitCfg := "{failure-threshold: style, ignored: [DL3006]}\n"
	jsonSplitCfg := "{\n  \"ignored\": [\n    \"DL3006\"\n  ]\n}\n"

	for _, tc := range []struct {
		name     string
		files    map[string]string
		ci       bool
		want     []string
		noCreate string
		fails    bool
	}{
		{
			name: "clean python dockerfile passes both halves",
			files: map[string]string{
				"Dockerfile":              cleanDockerfile,
				".dockerignore":           cleanIgnore,
				".hadolint.yaml":          hadolintCfg,
				"Dockerfile.j2":           "NOT VALID {{ j2 }}\n",
				"Dockerfile.jinja":        "NOT VALID {{ jinja }}\n",
				"Dockerfile.tmpl":         "NOT VALID {{ tmpl }}\n",
				"Dockerfile.tpl":          "NOT VALID {{ tpl }}\n",
				"scripts/check-docker.ts": checkDocker,
			},
		},
		{
			name: "latest and root caught by combined gate",
			files: map[string]string{
				"Dockerfile":              "FROM debian:latest\nUSER root\n",
				".dockerignore":           cleanIgnore,
				".hadolint.yaml":          hadolintCfg,
				"scripts/check-docker.ts": checkDocker,
			},
			want:  []string{"pinned-image", "final-user"},
			fails: true,
		},
		{
			name: "non-root and suffixed dockerfiles caught by check-docker alongside hadolint",
			files: map[string]string{
				"services/api/Dockerfile": "FROM debian:latest\nUSER root\n",
				"Dockerfile.prod":         "FROM debian:latest\nUSER root\n",
				"Containerfile":           "FROM debian:latest\nUSER root\n",
				"app.dockerfile":          "FROM debian:latest\nUSER root\n",
				".dockerignore":           cleanIgnore,
				".hadolint.yaml":          hadolintCfg,
				"scripts/check-docker.ts": checkDocker,
			},
			want:  []string{"services/api/Dockerfile", "Dockerfile.prod", "Containerfile", "app.dockerfile"},
			fails: true,
		},
		{
			name: "hadolint failure fails target alongside clean check-docker",
			files: map[string]string{
				"Dockerfile":              pinned + "RUN sudo true\nUSER 65532:65532\n",
				".dockerignore":           cleanIgnore,
				".hadolint.yaml":          hadolintCfg,
				"scripts/check-docker.ts": checkDocker,
			},
			want:  []string{"DL3004"},
			fails: true,
		},
		{
			name: "inline hadolint ignore rejected without .hadolint.yaml",
			files: map[string]string{
				"Dockerfile":              pinned + "# hadolint ignore=DL3004\nRUN sudo true\nUSER 65532:65532\n",
				".dockerignore":           cleanIgnore,
				"scripts/check-docker.ts": checkDocker,
			},
			want:  []string{"DL3004"},
			fails: true,
		},
		{
			name: "inline hadolint ignore rejected with a config that allows it",
			files: map[string]string{
				"Dockerfile":              pinned + "# hadolint ignore=DL3004\nRUN sudo true\nUSER 65532:65532\n",
				".dockerignore":           cleanIgnore,
				".hadolint.yaml":          commentOnlyCfg,
				"scripts/check-docker.ts": checkDocker,
			},
			want:  []string{"DL3004"},
			fails: true,
		},
		{
			name: "dash-prefixed dockerfile and metacharacter compose filename handled safely",
			files: map[string]string{
				"-h.Dockerfile":              "FROM debian:latest\nUSER root\n",
				"compose.$(touch pwned).yml": "services:\n  app:\n    image: nginx:1.27@sha256:" + strings.Repeat("0", 64) + "\n",
				"scripts/check-docker.ts":    checkDocker,
			},
			want:     []string{"DL3007", "pinned-image"},
			noCreate: "pwned",
			fails:    true,
		},
		{
			name: "hadolint config without check-docker.ts fails",
			files: map[string]string{
				"Dockerfile":     "FROM debian:latest\nUSER root\n",
				".hadolint.yaml": hadolintCfg,
			},
			want:  []string{"scripts/check-docker.ts"},
			fails: true,
		},
		{
			name: "CRLF hadolint config without check-docker.ts fails",
			files: map[string]string{
				"Dockerfile":     "FROM debian\nUSER 65532:65532\n",
				".hadolint.yaml": crlfSplitCfg,
			},
			want:  []string{"scripts/check-docker.ts"},
			fails: true,
		},
		{
			name: "inline YAML flow hadolint config without check-docker.ts fails",
			files: map[string]string{
				"Dockerfile":     "FROM debian\nUSER 65532:65532\n",
				".hadolint.yaml": inlineSplitCfg,
			},
			want:  []string{"scripts/check-docker.ts"},
			fails: true,
		},
		{
			name: "quoted multi-line hadolint config without check-docker.ts fails",
			files: map[string]string{
				"Dockerfile":     "FROM debian\nUSER 65532:65532\n",
				".hadolint.yaml": jsonSplitCfg,
			},
			want:  []string{"scripts/check-docker.ts"},
			fails: true,
		},
		{
			name: "comment-only DL3006 in .hadolint.yaml warns locally without check-docker.ts",
			files: map[string]string{
				"Dockerfile":     pinned + "USER 65532:65532\n",
				".hadolint.yaml": commentOnlyCfg,
			},
			want: []string{"did NOT run"},
		},
		{
			name: "compose without check-docker.ts warns locally",
			files: map[string]string{
				"compose.yml": "services:\n  app:\n    image: nginx:1.27@sha256:" + strings.Repeat("0", 64) + "\n",
			},
			want: []string{"did NOT run"},
		},
		{
			name: "compose without check-docker.ts fails in CI",
			files: map[string]string{
				"compose.yml": "services:\n  app:\n    image: nginx:1.27@sha256:" + strings.Repeat("0", 64) + "\n",
			},
			ci:    true,
			want:  []string{"scripts/check-docker.ts"},
			fails: true,
		},
		{
			name: "compose violation caught without Dockerfile",
			files: map[string]string{
				"compose.yml":             "services:\n  app:\n    image: nginx:1.27@sha256:" + strings.Repeat("0", 64) + "\n    privileged: true\n",
				"scripts/check-docker.ts": checkDocker,
			},
			want:  []string{"compose-privileged"},
			fails: true,
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			dir := t.TempDir()
			write(t, dir, tc.files)

			cmd := exec.CommandContext(t.Context(), "make", "-s", "-f", template, "docker")
			cmd.Dir = dir

			env := []string{"PATH=" + os.Getenv("PATH"), "HOME=" + os.Getenv("HOME")}
			if tc.ci {
				env = append(env, "CI=1")
			}

			cmd.Env = env

			out, err := cmd.CombinedOutput()
			if (err != nil) != tc.fails {
				t.Errorf("make docker: err=%v, want fails=%t\n%s", err, tc.fails, out)
			}

			for _, want := range tc.want {
				if !strings.Contains(string(out), want) {
					t.Errorf("make docker output missing %q:\n%s", want, out)
				}
			}

			if tc.noCreate != "" {
				if _, statErr := os.Stat(filepath.Join(dir, tc.noCreate)); statErr == nil {
					t.Errorf("command injection created %s", tc.noCreate)
				}
			}
		})
	}
}
