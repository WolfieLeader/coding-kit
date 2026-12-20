package kit

import (
	"os"
	"path"
	"strings"
	"testing"
	"testing/fstest"
)

// sources returns the kit's three source files as a file system that a test
// can change, keyed the way Load reads them.
func sources(t *testing.T) fstest.MapFS {
	t.Helper()

	files := fstest.MapFS{}

	for _, name := range []string{"checks.yaml", "decisions.yaml", "picks.yaml", "settings.yaml"} {
		data, err := os.ReadFile(name)
		if err != nil {
			t.Fatalf("read %s: %v", name, err)
		}

		files[path.Join(dir, name)] = &fstest.MapFile{Data: data}
	}

	return files
}

// TestLoadRejects breaks one thing in the kit's sources at a time and expects
// Load to name it.
func TestLoadRejects(t *testing.T) {
	t.Parallel()

	const logFatal = `
  - id: log-fatal
    job: End the process
    use: a returned error; only main decides to exit
    why: os.Exit skips every deferred call.
    call: ^log\.Fatal$
    package: log
`

	tests := []struct {
		name string
		file string
		old  string // the text to replace; empty appends
		new  string
		want string
	}{
		{
			name: "a path under another banned path", file: "picks.yaml",
			old: "imports: [go.uber.org/atomic]", new: "imports: [go.uber.org/atomic, go.uber.org/zap/zaptest$]",
			want: "go.uber.org/zap/zaptest$, which atomic bans, is under go.uber.org/zap, which logging already bans",
		},
		{
			name: "a path banned twice", file: "picks.yaml",
			old: "imports: [go.uber.org/atomic]", new: "imports: [go.uber.org/atomic, github.com/pkg/errors]",
			want: "github.com/pkg/errors is banned by errors and by atomic",
		},
		{
			name: "a choice that leaves both in", file: "picks.yaml",
			old:  "      - github.com/valkey-io/valkey-go\n      - github.com/valkey-io/valkey-glide\n    keep: [github.com/redis/go-redis/v9]",
			new:  "      - github.com/valkey-io/valkey-glide\n    keep: [github.com/redis/go-redis/v9]",
			want: "redis: github.com/valkey-io/valkey-go is kept by valkey and not banned here, so a project could have both",
		},
		{
			name: "a choice the default does not ban", file: "picks.yaml",
			old: "    keep: [github.com/redis/go-redis/v9]", new: "    keep: [github.com/redis/go-redis/v9, github.com/redis/extra]",
			want: "redis: github.com/redis/extra is kept here and not banned by valkey, so a project could have both",
		},
		{
			name: "a choice instead of no pick", file: "picks.yaml",
			old: "    instead-of: valkey", new: "    instead-of: keydb",
			want: `redis: instead-of names "keydb", which is no pick`,
		},
		{
			name: "a reason observed with another golangci-lint", file: "decisions.yaml",
			old: "why: \"In golangci-lint v2.16.0 it reports", new: "why: \"In golangci-lint v2.14.1 it reports",
			want: "decisions.yaml: asasalint: why names golangci-lint v2.14.1, and the kit pins v2.16.0: check the reason on v2.16.0",
		},
		{
			name: "a second document", file: "settings.yaml",
			new:  "---\nsettings: {}\n",
			want: "settings.yaml holds more than one YAML document",
		},
		{
			name: "a kept path that is banned", file: "picks.yaml",
			old: "keep: [math/rand/v2]", new: "keep: [math/rand/v2, go.uber.org/zap/zapcore]",
			want: "go.uber.org/zap/zapcore is kept by one pick and banned by logging",
		},
		{
			name: "a kept path marked exact", file: "picks.yaml",
			old: "keep: [math/rand/v2]", new: "keep: [math/rand/v2$]",
			want: "math/rand/v2$: only a banned path ends with $",
		},
		{
			name: "two picks with one message", file: "picks.yaml",
			new:  logFatal,
			want: "the message of os-exit is part of the message of log-fatal",
		},
		{
			name: "a quote in a message", file: "picks.yaml",
			old: "why: os.Exit skips every deferred call.", new: `why: os.Exit skips every "deferred" call.`,
			want: "os-exit: use and why take no double quote and no backslash",
		},
		{
			name: "both scopes on one pick", file: "picks.yaml",
			old: "    only-in: _test\\.go$\n", new: "    only-in: _test\\.go$\n    allow-in: x\n",
			want: "sleep-in-tests: set allow-in or only-in, not both",
		},
		{
			name: "a call with no package", file: "picks.yaml",
			old: "    call: ^os\\.Exit$\n    package: os\n", new: "    call: ^os\\.Exit$\n",
			want: "os-exit: the call names something in a package: set package to its import path",
		},
		{
			name: "a builtin with a package", file: "picks.yaml",
			old: "    call: ^panic$\n", new: "    call: ^panic$\n    package: builtin\n",
			want: `panic: the call must begin with ^builtin\., the name of package builtin`,
		},
		{
			name: "a call under another package's name", file: "picks.yaml",
			old: "    package: log/slog\n", new: "    package: log\n",
			want: `default-logger: the call must begin with ^log\., the name of package log`,
		},
		{
			name: "a call with a dot that is not escaped", file: "picks.yaml",
			old: "    call: ^os\\.Exit$\n", new: "    call: ^os.Exit$\n",
			want: `os-exit: the call must begin with ^os\., the name of package os`,
		},
		{
			name: "an import ban with a package", file: "picks.yaml",
			old: "imports: [go.uber.org/atomic]", new: "imports: [go.uber.org/atomic]\n    package: sync/atomic",
			want: "atomic: allow-in, only-in, layers and package apply to a call ban only",
		},
		{
			name: "a check decided twice", file: "checks.yaml",
			old: "[omitzero]", new: "[omitzero, rangeint]",
			want: "checks.yaml: modernize: rangeint is decided twice",
		},
		{
			name: "checks without a reason", file: "checks.yaml",
			old: "      why: \"Replacing omitempty with omitzero changes the JSON a program writes.\"\n", new: "",
			want: "checks.yaml: modernize: group 2: why must be a sentence that ends with a period",
		},
		{
			name: "checks of a linter the kit cannot list", file: "checks.yaml",
			old: "\nchecks:\n", new: "\nchecks:\n  errcheck:\n    - state: on\n      why: One.\n      checks: [a]\n",
			want: "checks.yaml: errcheck: the kit does not know how to tell this linter which checks run",
		},
		{
			name: "checks of a linter that is off", file: "decisions.yaml",
			old: "  - name: modernize\n    state: on\n", new: "  - name: modernize\n    state: off\n",
			want: "checks.yaml: modernize has checks decided and is not on",
		},
		{
			name: "a linter with checks that has none decided", file: "checks.yaml",
			old: "\n  modernize:\n", new: "\n  mirror:\n",
			want: "checks.yaml: modernize has checks of its own, and none is decided",
		},
		{
			name: "a group with an unknown state and no checks", file: "checks.yaml",
			old:  "    - state: off\n      why: \"Replacing omitempty with omitzero changes the JSON a program writes.\"\n      checks:\n        [omitzero]\n",
			new:  "    - state: maybe\n      why: \"Replacing omitempty with omitzero changes the JSON a program writes.\"\n      checks: []\n",
			want: "checks.yaml: modernize: group 2: state is \"maybe\", want on or off\nchecks.yaml: modernize: group 2 names no checks",
		},
		{
			name: "a threshold that drops findings", file: "settings.yaml",
			old: "\n  gosec:\n", new: "\n  gosec:\n    severity: high\n",
			want: "settings.yaml: gosec: severity decides which checks report, which checks.yaml does",
		},
		{
			name: "every revive rule at once", file: "settings.yaml",
			old: "\n  revive:\n", new: "\n  revive:\n    enable-all-rules: true\n",
			want: "settings.yaml: revive: enable-all-rules decides which checks report, which checks.yaml does",
		},
		{
			name: "a revive rule that is named and disabled", file: "settings.yaml",
			old: "      - name: datarace\n", new: "      - name: datarace\n        disabled: true\n",
			want: "settings.yaml: revive: the rule datarace is disabled: turn it off in checks.yaml",
		},
		{
			name: "settings that choose checks", file: "settings.yaml",
			old: "\nsettings:\n", new: "\nsettings:\n  govet:\n    enable-all: true\n",
			want: "settings.yaml: govet: enable-all decides which checks report, which checks.yaml does",
		},
		{
			name: "a revive rule that is not turned on", file: "settings.yaml",
			old: "      - name: datarace\n", new: "      - name: datarace\n      - name: atomic\n",
			want: "settings.yaml: revive runs the rules [atomic datarace defer forbidden-call-in-wg-go unreachable-code], and checks.yaml turns on [datarace defer forbidden-call-in-wg-go unreachable-code]",
		},
		{
			name: "an unknown field", file: "picks.yaml",
			old: "    only-in: _test\\.go$\n", new: "    only-on: _test\\.go$\n",
			want: "only-on",
		},
		{
			name: "a state that is neither on nor off", file: "decisions.yaml",
			old: "  - name: arangolint\n    state: off", new: "  - name: arangolint\n    state: later",
			want: `arangolint: state is "later", want on or off`,
		},
		{
			name: "settings for a generated linter", file: "settings.yaml",
			old: "\nsettings:\n", new: "\nsettings:\n  depguard: {}\n",
			want: "the settings of depguard are generated",
		},
		{
			name: "settings for a linter that is off", file: "settings.yaml",
			old: "\nsettings:\n", new: "\nsettings:\n  misspell: {}\n",
			want: "misspell has settings and is not on",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			files := sources(t)
			file := files[path.Join(dir, tt.file)]
			text := string(file.Data)

			if strings.Count(text, tt.old) != 1 && tt.old != "" {
				t.Fatalf("%q is in %s %d times, want once", tt.old, tt.file, strings.Count(text, tt.old))
			}

			if tt.old == "" {
				text += tt.new
			} else {
				text = strings.Replace(text, tt.old, tt.new, 1)
			}

			file.Data = []byte(text)

			_, err := Load(files)
			if err == nil || !strings.Contains(err.Error(), tt.want) {
				t.Errorf("Load: got %v, want an error with %q", err, tt.want)
			}
		})
	}
}

// TestProfileWithoutSettings renders a profile when settings.yaml configures
// no linter but revive, whose rules it must hold: the generated settings and
// the lists of checks still have to be written.
func TestProfileWithoutSettings(t *testing.T) {
	t.Parallel()

	files := sources(t)
	files[path.Join(dir, "settings.yaml")].Data = []byte("formatters: [gofumpt]\nsettings:\n  revive:\n    rules:\n" +
		"      - name: datarace\n      - name: defer\n      - name: forbidden-call-in-wg-go\n      - name: unreachable-code\n")

	k, err := Load(files)
	if err != nil {
		t.Fatalf("load: %v", err)
	}

	profile, err := k.Profile("service")
	if err != nil {
		t.Fatalf("render: %v", err)
	}

	for _, want := range []string{"depguard:", "enabled-checks:", "includes:"} {
		if !strings.Contains(string(profile), want) {
			t.Errorf("the profile has no %s", want)
		}
	}
}

// TestStandInVersion checks that a stand-in module gets a version Go accepts
// for its path: a major version only where the path names one.
func TestStandInVersion(t *testing.T) {
	t.Parallel()

	for pkg, want := range map[string]string{
		"github.com/pkg/errors":        "v0.0.0",
		"github.com/jackc/pgx/v5":      "v5.0.0",
		"gopkg.in/yaml.v3":             "v3.0.0",
		"example.com/api/core/v1":      "v0.0.0",
		"example.com/api/core/v1beta1": "v0.0.0",
	} {
		if got := standInVersion(pkg); got != want {
			t.Errorf("standInVersion(%s) = %s, want %s", pkg, got, want)
		}
	}
}
