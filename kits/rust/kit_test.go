package rust

import (
	"bytes"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

func load(t *testing.T) *Kit {
	t.Helper()

	k, err := Load()
	if err != nil {
		t.Fatalf("load the Rust kit: %v", err)
	}

	return k
}

// TestEveryRuleIsDecided compares rustc-lints.yaml and clippy.yaml against the
// recorded rule lists in testdata/rules/ (and live rustc/clippy when installed).
func TestEveryRuleIsDecided(t *testing.T) {
	t.Parallel()

	k := load(t)

	checkRustcList(t, k, readRuleFile(t, "rustc.txt"))
	checkClippyList(t, k, readRuleFile(t, "clippy.txt"))

	// When rustc is installed at the pinned version, verify live output matches testdata/rules/.
	if rustcBin, err := exec.LookPath("rustc"); err == nil {
		out, err := exec.CommandContext(t.Context(), rustcBin, "--version").Output()
		if err != nil {
			t.Fatalf("rustc --version: %v", err)
		}

		if !strings.Contains(string(out), "rustc "+k.Decisions.Rust+" ") {
			t.Fatalf("installed %q does not match pinned Rust %s", strings.TrimSpace(string(out)), k.Decisions.Rust)
		}

		helpOut, err := exec.CommandContext(t.Context(), rustcBin, "-W", "help").Output()
		if err != nil {
			t.Fatalf("rustc -W help: %v", err)
		}

		checkRustcList(t, k, parseRustcHelp(string(helpOut)))
	} else if os.Getenv("CI") != "" {
		t.Fatal("rustc is required in CI")
	}
}

func readRuleFile(t *testing.T, name string) map[string][]string {
	t.Helper()

	data, err := os.ReadFile(filepath.Join("testdata", "rules", name))
	if err != nil {
		t.Fatalf("read testdata/rules/%s: %v", name, err)
	}

	out := map[string][]string{}

	for line := range strings.Lines(string(data)) {
		fields := strings.Fields(line)
		if len(fields) >= 2 {
			out[fields[0]] = fields[1:]
		}
	}

	return out
}

func parseRustcHelp(out string) map[string][]string {
	res := map[string][]string{}
	re := regexp.MustCompile(`^\s+([a-z0-9_-]+)\s+(allow|warn|deny|forbid)\s+`)
	inSection := false

	for line := range strings.Lines(out) {
		switch {
		case strings.HasPrefix(line, "Lint checks provided by rustc:"):
			inSection = true
		case strings.HasPrefix(line, "Lint groups provided by rustc:"):
			inSection = false
		case inSection:
			if m := re.FindStringSubmatch(line); len(m) >= 3 && m[1] != "----" {
				name := strings.ReplaceAll(m[1], "-", "_")
				res[name] = []string{m[2]}
			}
		}
	}

	return res
}

func checkRustcList(t *testing.T, k *Kit, has map[string][]string) {
	t.Helper()

	decided := make(map[string]RustcLint, len(k.RustcLints))
	for _, l := range k.RustcLints {
		decided[l.Name] = l
	}

	for name, meta := range has {
		l, ok := decided[name]
		if !ok {
			t.Errorf("rustc lint %q is not decided in rustc-lints.yaml", name)

			continue
		}

		if l.Default != meta[0] {
			t.Errorf("rustc lint %q: default is %q, tool reports %q", name, l.Default, meta[0])
		}
	}

	for name := range decided {
		if _, ok := has[name]; !ok {
			t.Errorf("rustc lint %q is decided in rustc-lints.yaml but missing from rustc %s", name, k.RustcVersion)
		}
	}
}

func checkClippyList(t *testing.T, k *Kit, has map[string][]string) {
	t.Helper()

	decided := make(map[string]ClippyLint, len(k.ClippyLints))
	for _, l := range k.ClippyLints {
		decided[l.Name] = l
	}

	for name, meta := range has {
		l, ok := decided[name]
		if !ok {
			t.Errorf("clippy lint %q is not decided in clippy.yaml", name)

			continue
		}

		if len(meta) >= 2 && (l.Category != meta[0] || l.Default != meta[1]) {
			t.Errorf("clippy lint %q: yaml has (%s, %s), tool reports (%s, %s)", name, l.Category, l.Default, meta[0], meta[1])
		}
	}

	for name := range decided {
		if _, ok := has[name]; !ok {
			t.Errorf("clippy lint %q is decided in clippy.yaml but missing from clippy %s", name, k.ClippyVer)
		}
	}
}

// TestRenderedProfilesMatchYAML verifies that profiles/{service,library,cli}/
// match k.Render() byte-for-byte with no drift or stale files.
func TestRenderedProfilesMatchYAML(t *testing.T) {
	t.Parallel()

	k := load(t)
	want := k.Render()

	for rel, expected := range want {
		got, err := os.ReadFile(rel)
		if err != nil {
			t.Errorf("missing generated file %s (run `go run ./kits/rust/cmd/render`): %v", rel, err)

			continue
		}

		if !bytes.Equal(got, expected) {
			t.Errorf("%s drifted from YAML sources; run `go run ./kits/rust/cmd/render`", rel)
		}
	}

	// Ensure no extra files sit under profiles/.
	err := filepath.WalkDir("profiles", func(path string, d os.DirEntry, walkErr error) error {
		if walkErr != nil || d.IsDir() {
			return walkErr
		}

		if _, ok := want[path]; !ok {
			t.Errorf("unexpected file %s under profiles/", path)
		}

		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

// TestNoBarePedanticOrRestrictionGroups verifies rendered Cargo.lints.toml
// files never enable bare pedantic, restriction, or nursery groups.
func TestNoBarePedanticOrRestrictionGroups(t *testing.T) {
	t.Parallel()

	forbidden := regexp.MustCompile(`(?m)^(?:pedantic|restriction|nursery)\s*=`)

	for _, profile := range Profiles {
		path := filepath.Join("profiles", profile, "Cargo.lints.toml")
		data, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}

		if m := forbidden.Find(data); m != nil {
			t.Errorf("%s enables bare lint group %q; every lint must be decided individually", path, string(m))
		}
	}
}

// TestToolsTSVParity holds decisions.yaml to the exact tool releases pinned in
// kits/repo/tools/tools.tsv.
func TestToolsTSVParity(t *testing.T) {
	t.Parallel()

	k := load(t)

	data, err := os.ReadFile(filepath.Join("..", "repo", "tools", "tools.tsv"))
	if err != nil {
		t.Fatalf("read tools.tsv: %v", err)
	}

	pinned := map[string]string{}

	for line := range strings.Lines(string(data)) {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}

		fields := strings.Split(line, "\t")
		if len(fields) >= 2 {
			pinned[fields[0]] = fields[1]
		}
	}

	for tool, want := range map[string]string{
		"cargo-deny":     k.Decisions.CargoDeny,
		"cargo-nextest":  k.Decisions.CargoNextest,
		"cargo-llvm-cov": k.Decisions.CargoLlvmCov,
		"cargo-machete":  k.Decisions.CargoMachete,
		"opengrep":       k.Decisions.Opengrep,
		"osv-scanner":    k.Decisions.OsvScanner,
	} {
		if got := pinned[tool]; got != want {
			t.Errorf("tools.tsv pins %s=%q, want decisions.yaml %q", tool, got, want)
		}
	}
}

// TestEveryOwnCheckInOpengrep ensures checks.yaml and opengrep/request-input.yaml
// declare the exact same set of rules.
func TestEveryOwnCheckInOpengrep(t *testing.T) {
	t.Parallel()

	k := load(t)

	data, err := os.ReadFile(filepath.Join("opengrep", "request-input.yaml"))
	if err != nil {
		t.Fatal(err)
	}

	re := regexp.MustCompile(`(?m)^\s*-\s+id:\s+([a-z0-9-]+)\s*$`)

	var inOpengrep []string
	for _, m := range re.FindAllStringSubmatch(string(data), -1) {
		inOpengrep = append(inOpengrep, m[1])
	}

	slices.Sort(inOpengrep)

	want := NamedChecks(k.Own, stateOn)
	if !slices.Equal(inOpengrep, want) {
		t.Errorf("opengrep/request-input.yaml defines %v, want checks.yaml %v", inOpengrep, want)
	}
}
