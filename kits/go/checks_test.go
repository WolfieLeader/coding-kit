package kit

import (
	"bytes"
	"errors"
	"maps"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

// The lines golangci-lint v2.16.0 prints about a linter's checks when
// GL_DEBUG names the linter: the checks it has, and the ones a configuration
// leaves running.
var debugLists = map[string]struct{ has, runs []string }{
	"gocritic":    {[]string{"Enabled by default checks", "Disabled by default checks"}, []string{"Final used checks"}},
	"govet":       {[]string{"All available analyzers"}, []string{"Enabled by config analyzers"}},
	"revive":      {[]string{"All available rules"}, []string{"Enabled by config rules"}},
	"staticcheck": {[]string{"All available checks"}, []string{"Enabled by config checks"}},
}

// The settings whose values golangci-lint checks against a list of names.
// `config verify` prints that list when a value is none of them.
var verifiedLists = map[string]string{"godoclint": "enable", "gosec": "includes", "modernize": "disable", "testifylint": "enable"}

// debugged runs a profile over an empty module and returns what
// golangci-lint says about the checks of the linters above.
func debugged(t *testing.T, config string) string {
	t.Helper()

	dir := t.TempDir()

	for name, content := range map[string]string{
		"go.mod": "module example.com/app\n\ngo 1.27.0\n",
		"app.go": "// Package app is empty.\npackage app\n",
	} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o600); err != nil {
			t.Fatalf("write %s: %v", name, err)
		}
	}

	config, err := filepath.Abs(config)
	if err != nil {
		t.Fatalf("resolve the configuration: %v", err)
	}

	cmd := exec.CommandContext(t.Context(), "golangci-lint", "run", "--allow-parallel-runners", "--config", config)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "GL_DEBUG="+strings.Join(slices.Sorted(maps.Keys(debugLists)), ","), "GOLANGCI_LINT_CACHE="+t.TempDir())

	var said bytes.Buffer
	cmd.Stderr = &said

	if err := cmd.Run(); err != nil {
		t.Fatalf("golangci-lint run: %v\n%s", err, said.String())
	}

	return said.String()
}

// listed returns the names of the debug lines of a linter with the given
// labels, sorted.
func listed(t *testing.T, said, linter string, labels []string) []string {
	t.Helper()

	var names []string

	for _, label := range labels {
		line := regexp.MustCompile(`\[` + linter + `\] ` + regexp.QuoteMeta(label) + ` \((\d+)\): ([^"]*)"`).FindStringSubmatch(said)
		if line == nil {
			t.Fatalf("golangci-lint prints no line %q for %s", label, linter)
		}

		for name := range strings.SplitSeq(line[2], ",") {
			// revive ends its list with a period.
			names = append(names, strings.TrimSuffix(strings.TrimSpace(name), "."))
		}
	}

	slices.Sort(names)

	return names
}

// verified returns the names golangci-lint accepts for a setting of a
// linter: it asks `config verify` about a name that is none of them.
func verified(t *testing.T, linter, setting string) []string {
	t.Helper()

	config := filepath.Join(t.TempDir(), "probe.yml")
	content := "version: \"2\"\nlinters:\n  settings:\n    " + linter + ":\n      " + setting + ": [no-such-check]\n"

	if err := os.WriteFile(config, []byte(content), 0o600); err != nil {
		t.Fatalf("write the probe: %v", err)
	}

	said, err := exec.CommandContext(t.Context(), "golangci-lint", "config", "verify", "--config", config).CombinedOutput()

	if _, refused := errors.AsType[*exec.ExitError](err); !refused {
		t.Fatalf("golangci-lint config verify accepts a check that does not exist: %v\n%s", err, said)
	}

	line := regexp.MustCompile(`value must be one of (.*)`).FindSubmatch(said)
	if line == nil {
		t.Fatalf("golangci-lint config verify names no checks for %s:\n%s", linter, said)
	}

	var names []string
	for _, name := range regexp.MustCompile(`'([^']+)'`).FindAllSubmatch(line[1], -1) {
		names = append(names, string(name[1]))
	}

	slices.Sort(names)

	return names
}

// TestEveryCheckIsDecided fails when the installed golangci-lint has a check,
// inside a linter with checks of its own, that checks.yaml does not decide,
// or the other way round; and when a profile leaves running anything but the
// checks that are on.
func TestEveryCheckIsDecided(t *testing.T) {
	k := load(t)
	said := debugged(t, ProfilePath("service"))

	decided := func(linter string) []string {
		all := slices.Concat(k.Checked(linter, stateOn), k.Checked(linter, stateOff))
		slices.Sort(all)

		return all
	}

	for linter, lists := range debugLists {
		if has := listed(t, said, linter, lists.has); !slices.Equal(decided(linter), has) {
			t.Errorf("%s: %s", linter, difference(decided(linter), has))
		}

		if runs, on := listed(t, said, linter, lists.runs), k.Checked(linter, stateOn); !slices.Equal(runs, on) {
			t.Errorf("%s: the profile runs %v, and checks.yaml turns on %v", linter, runs, on)
		}
	}

	for linter, setting := range verifiedLists {
		if has := verified(t, linter, setting); !slices.Equal(decided(linter), has) {
			t.Errorf("%s: %s", linter, difference(decided(linter), has))
		}
	}

	for linter := range checkLists() {
		_, debug := debugLists[linter]
		_, verify := verifiedLists[linter]

		runs := func(role string) bool {
			return slices.ContainsFunc(k.Enabled(role), func(d Decision) bool { return d.Name == linter })
		}

		// golangci-lint prints a linter's checks when it builds the linter, so
		// the debug lines come from the service profile.
		if debug && !runs("service") {
			t.Errorf("%s has checks of its own, and the service profile does not run it", linter)
		}

		if !slices.ContainsFunc(Roles(), runs) {
			t.Errorf("%s has checks of its own, and no profile runs it", linter)
		}

		if !debug && !verify {
			t.Errorf("%s has checks of its own, and this test does not ask golangci-lint for them", linter)
		}
	}
}

// difference names the checks that only one of two sorted lists holds.
func difference(decided, has []string) string {
	var undecided, gone []string

	for _, check := range has {
		if _, found := slices.BinarySearch(decided, check); !found {
			undecided = append(undecided, check)
		}
	}

	for _, check := range decided {
		if _, found := slices.BinarySearch(has, check); !found {
			gone = append(gone, check)
		}
	}

	var parts []string

	if len(undecided) > 0 {
		parts = append(parts, "golangci-lint has "+strings.Join(undecided, ", ")+", which checks.yaml does not decide")
	}

	if len(gone) > 0 {
		parts = append(parts, "checks.yaml decides "+strings.Join(gone, ", ")+", which golangci-lint does not have")
	}

	return strings.Join(parts, "; ")
}
