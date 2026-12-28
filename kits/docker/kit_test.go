package docker

import (
	"os"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// lines reads a rule list of testdata/rules: one rule a line, then words
// about it.
func lines(t *testing.T, name string) map[string]string {
	t.Helper()

	data, err := os.ReadFile("testdata/rules/" + name)
	if err != nil {
		t.Fatalf("read the rule list: %v", err)
	}

	rules := map[string]string{}

	for line := range strings.Lines(string(data)) {
		rule, note, _ := strings.Cut(strings.TrimSpace(line), " ")
		rules[rule] = note
	}

	return rules
}

func load(t *testing.T) *Kit {
	t.Helper()

	k, err := Load()
	if err != nil {
		t.Fatalf("load the kit: %v", err)
	}

	return k
}

// TestEveryRuleIsDecided compares the decisions with the rules each tool has
// at the pinned release, which rules.sh writes: a rule an upgrade adds fails
// until it is decided, and one it removes fails until its decision goes.
func TestEveryRuleIsDecided(t *testing.T) {
	t.Parallel()

	k := load(t)

	var codes []string

	for _, g := range k.Groups {
		for _, c := range g.Codes {
			codes = append(codes, strconv.Itoa(c))
		}
	}

	for _, tt := range []struct {
		list    string
		decided []string
	}{
		{"hadolint.txt", slices.Concat(Named(k.Rules, stateOn), Named(k.Rules, stateOff))},
		{"buildkit.txt", slices.Concat(Named(k.Checks, stateOn), Named(k.Checks, stateOff))},
		{"shellcheck.txt", codes},
	} {
		has := lines(t, tt.list)

		for rule := range has {
			if !slices.Contains(tt.decided, rule) {
				t.Errorf("%s: %s is not decided", tt.list, rule)
			}
		}

		for _, rule := range tt.decided {
			if _, ok := has[rule]; !ok {
				t.Errorf("%s: %s is decided and the tool has no such rule", tt.list, rule)
			}
		}
	}
}

// TestOptionalCodesAreOff: hadolint turns on none of ShellCheck's optional
// checks, so a code only they report is decided off, and the reason says so.
func TestOptionalCodesAreOff(t *testing.T) {
	t.Parallel()

	k := load(t)
	off := k.Codes(stateOff)

	for code := range lines(t, "shellcheck-optional.txt") {
		// SC2154 is a default check too; an optional one reuses its code.
		if code != "2154" && !slices.Contains(off, "SC"+code) {
			t.Errorf("SC%s is reported only by an optional check, which hadolint never runs: decide it off", code)
		}
	}
}

// TestExperimentalChecksAreOff: BuildKit runs an experimental check only when
// its settings name it, and the kit names none.
func TestExperimentalChecksAreOff(t *testing.T) {
	t.Parallel()

	k := load(t)

	for rule, note := range lines(t, "buildkit.txt") {
		if note == "experimental" && k.On(rule) {
			t.Errorf("%s is experimental and on: BuildKit does not run it", rule)
		}
	}
}

// TestHadolintConfig holds the copyable .hadolint.yaml to the decisions: it
// ignores every rule and ShellCheck code that is off and nothing else, fails
// on every level, and reads no inline ignore comment.
func TestHadolintConfig(t *testing.T) {
	t.Parallel()

	k := load(t)

	data, err := os.ReadFile(".hadolint.yaml")
	if err != nil {
		t.Fatal(err)
	}

	var got struct {
		FailureThreshold    string   `yaml:"failure-threshold"`
		DisableIgnorePragma bool     `yaml:"disable-ignore-pragma"`
		Ignored             []string `yaml:"ignored"`
	}

	if err = decodeOne(data, ".hadolint.yaml", &got); err != nil {
		t.Fatal(err)
	}

	if got.FailureThreshold != "style" || !got.DisableIgnorePragma {
		t.Errorf(".hadolint.yaml: failure-threshold %q and disable-ignore-pragma %t, want style and true", got.FailureThreshold, got.DisableIgnorePragma)
	}

	if want := append(Named(k.Rules, stateOff), k.Codes(stateOff)...); !slices.Equal(got.Ignored, want) {
		t.Errorf(".hadolint.yaml ignores\n%v\nwant the rules and codes that are off, in order:\n%v", got.Ignored, want)
	}
}

func TestOwnCheckCount(t *testing.T) {
	t.Parallel()

	data, err := os.ReadFile("README.md")
	if err != nil {
		t.Fatal(err)
	}

	want := "[checks.yaml](checks.yaml) (" + strconv.Itoa(len(load(t).Own)) + " checks)"
	if !strings.Contains(string(data), want) {
		t.Errorf("README.md should list %s", want)
	}
}
