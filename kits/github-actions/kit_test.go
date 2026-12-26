package githubactions

import (
	"bytes"
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"testing"

	"go.yaml.in/yaml/v4"
)

func load(t *testing.T) *Kit {
	t.Helper()

	k, err := Load()
	if err != nil {
		t.Fatal(err)
	}

	return k
}

// lines reads a file of testdata, one name a line.
func lines(t *testing.T, name string) []string {
	t.Helper()

	data, err := os.ReadFile(filepath.Join("testdata", name))
	if err != nil {
		t.Fatal(err)
	}

	return strings.Fields(string(data))
}

func names(rules []Rule) []string {
	out := make([]string, 0, len(rules))
	for _, r := range rules {
		out = append(out, r.Name)
	}

	return out
}

// TestEveryRuleIsDecided compares the decisions with the lists rules.sh
// writes from the pinned releases: a rule a new release adds fails until it
// is decided, and a decision for a rule that is gone fails too.
func TestEveryRuleIsDecided(t *testing.T) {
	t.Parallel()

	k := load(t)

	for _, tt := range []struct {
		list    string
		decided []Rule
	}{{"zizmor-audits.txt", k.Audits}, {"actionlint-checks.txt", k.Checks}} {
		have := lines(t, tt.list)
		decided := names(tt.decided)

		for _, name := range have {
			if !slices.Contains(decided, name) {
				t.Errorf("%s lists %q, and decisions.yaml does not decide it", tt.list, name)
			}
		}

		for _, name := range decided {
			if !slices.Contains(have, name) {
				t.Errorf("decisions.yaml decides %q, which %s does not list", name, tt.list)
			}
		}

		if !slices.IsSorted(decided) {
			t.Errorf("the decisions of %s are not in alphabetical order", tt.list)
		}
	}
}

// TestDecisionsAreWhole loads a broken copy of the decisions and expects
// each problem to be named.
func TestDecisionsAreWhole(t *testing.T) {
	t.Parallel()

	k := Kit{
		Audits: []Rule{
			{Name: "a", State: "on", Why: "x"},
			{Name: "b", State: "maybe", Why: ""},
			{Name: "c", State: "off", Persona: "regular", Why: "x"},
		},
		Checks: []Rule{
			{Name: "a", State: "on", Online: true, Why: "x"},
			{Name: "d", State: "off", Why: "x"},
			{Name: "e", State: "on", Match: "x", Why: "x"},
		},
		ZizmorSettings: map[string]map[string]any{"c": {"x": 1}},
	}

	err := k.validate()
	for _, want := range []string{
		`zizmor audit "a" is on and its persona is ""`,
		`state is "maybe"`,
		`zizmor audit "b" has no reason`,
		`only a zizmor audit that is on has a persona`,
		`actionlint check "a" is decided twice`,
		`zizmor-settings: "c" is no zizmor audit that is on`,
		`actionlint check "d": an actionlint check that is off, and only it, has a match`,
		`actionlint check "e": an actionlint check that is off, and only it, has a match`,
	} {
		if err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("validate() = %v, want it to say %s", err, want)
		}
	}
}

// TestDecodeOne holds decisions.yaml to one document: a second one would be dropped without a word.
func TestDecodeOne(t *testing.T) {
	t.Parallel()

	for _, tt := range []struct{ name, data, want string }{
		{"one document", "actionlint: v1\n", ""},
		{"a second document", "actionlint: v1\n---\nzizmor: v1\n", "decisions.yaml holds more than one YAML document"},
		{"an empty second document", "actionlint: v1\n---\n", "decisions.yaml holds more than one YAML document"},
		{"a second document that does not parse", "actionlint: v1\n---\nzizmor: [v1\n", "decisions.yaml holds more than one YAML document"},
		{"an unknown field", "actionlnt: v1\n", "parse decisions.yaml"},
		{"no document", "", "parse decisions.yaml"},
	} {
		var k Kit

		err := decodeOne([]byte(tt.data), "decisions.yaml", &k)
		if (err == nil) != (tt.want == "") || err != nil && !strings.Contains(err.Error(), tt.want) {
			t.Errorf("%s: decodeOne() = %v, want %q", tt.name, err, tt.want)
		}
	}
}

// TestToolsArePinned checks that kits/repo/tools/tools.tsv installs the releases the
// decisions are about.
func TestToolsArePinned(t *testing.T) {
	t.Parallel()

	k := load(t)

	data, err := os.ReadFile(filepath.Join("..", "repo", "tools", "tools.tsv"))
	if err != nil {
		t.Fatal(err)
	}

	pinned := map[string][]string{}

	for line := range strings.Lines(string(data)) {
		fields := strings.Split(line, "\t")
		if len(fields) > 1 {
			pinned[fields[0]] = append(pinned[fields[0]], fields[1])
		}
	}

	for tool, want := range map[string]string{"actionlint": k.Actionlint, "zizmor": k.Zizmor} {
		if got := pinned[tool]; len(got) == 0 || slices.ContainsFunc(got, func(v string) bool { return v != want }) {
			t.Errorf("kits/repo/tools/tools.tsv pins %s at %v, and decisions.yaml at %s", tool, got, want)
		}
	}
}

// TestZizmorConfig holds the copyable zizmor.yml to the decisions: every
// audit that is off is disabled, every audit that takes settings gets the
// decided ones, and it names no audit the decisions do not.
func TestZizmorConfig(t *testing.T) {
	t.Parallel()

	k := load(t)

	data, err := os.ReadFile("zizmor.yml")
	if err != nil {
		t.Fatal(err)
	}

	var got struct {
		Rules map[string]struct {
			Disable bool           `yaml:"disable"`
			Config  map[string]any `yaml:"config"`
		} `yaml:"rules"`
	}

	decoder := yaml.NewDecoder(bytes.NewReader(data))
	decoder.KnownFields(true)

	if err = decoder.Decode(&got); err != nil {
		t.Fatalf("zizmor.yml: %v", err)
	}

	for _, a := range k.Audits {
		r := got.Rules[a.Name]
		delete(got.Rules, a.Name)

		if r.Disable == a.On() {
			t.Errorf("zizmor.yml: %s: disable is %t, and the audit is %s", a.Name, r.Disable, a.State)
		}

		if !reflect.DeepEqual(r.Config, k.ZizmorSettings[a.Name]) {
			t.Errorf("zizmor.yml: %s: settings %v, and decisions.yaml has %v", a.Name, r.Config, k.ZizmorSettings[a.Name])
		}
	}

	for name := range got.Rules {
		t.Errorf("zizmor.yml names %q, which decisions.yaml does not decide", name)
	}
}

// personaEntry is one entry of AUDIT_PERSONAS in scripts/check-workflows.ts.
var personaEntry = regexp.MustCompile(`^  "?([a-z-]+)"?: "([a-z]+)",$`)

// TestZizmorPersonas holds the personas check-workflows.ts keeps zizmor's
// findings at to the decisions: an audit that is on and kept above regular is
// listed with its persona, and no other audit is.
func TestZizmorPersonas(t *testing.T) {
	t.Parallel()

	k := load(t)

	data, err := os.ReadFile(filepath.Join("scripts", "check-workflows.ts"))
	if err != nil {
		t.Fatal(err)
	}

	_, table, found := strings.Cut(string(data), "const AUDIT_PERSONAS: Readonly<Record<string, string>> = {\n")
	table, _, closed := strings.Cut(table, "};\n")

	if !found || !closed {
		t.Fatal("check-workflows.ts has no AUDIT_PERSONAS table")
	}

	got := map[string]string{}

	for line := range strings.Lines(table) {
		m := personaEntry.FindStringSubmatch(strings.TrimSuffix(line, "\n"))
		if m == nil {
			t.Fatalf("AUDIT_PERSONAS: a line that is not an entry: %q", line)
		}

		got[m[1]] = m[2]
	}

	want := map[string]string{}

	for _, a := range k.Audits {
		if a.On() && a.Persona != "regular" {
			want[a.Name] = a.Persona
		}
	}

	if !maps.Equal(got, want) {
		t.Errorf("check-workflows.ts keeps zizmor's audits at %v, and decisions.yaml at %v", got, want)
	}
}

// TestActionlintConfig holds the copyable actionlint.yaml to the decisions:
// it ignores the whole messages of every check that is off and of every gap,
// in every file, and nothing else.
func TestActionlintConfig(t *testing.T) {
	t.Parallel()

	k := load(t)

	data, err := os.ReadFile("actionlint.yaml")
	if err != nil {
		t.Fatal(err)
	}

	var got struct {
		Paths map[string]struct {
			Ignore []string `yaml:"ignore"`
		} `yaml:"paths"`
	}

	decoder := yaml.NewDecoder(bytes.NewReader(data))
	decoder.KnownFields(true)

	if err = decoder.Decode(&got); err != nil {
		t.Fatalf("actionlint.yaml: %v", err)
	}

	var want, have []string

	for _, c := range k.Checks {
		if !c.On() {
			want = append(want, "^(?:"+c.Match+")$")
		}
	}

	for _, g := range k.Gaps {
		want = append(want, "^(?:"+g.Match+")$")
	}

	for glob, p := range got.Paths {
		if glob != "**" {
			t.Errorf("actionlint.yaml: paths names %q, and the kit's ignores hold in every file (**)", glob)
		}

		have = append(have, p.Ignore...)
	}

	slices.Sort(want)
	slices.Sort(have)

	for _, w := range want {
		if !slices.Contains(have, w) {
			t.Errorf("actionlint.yaml does not ignore %s", w)
		}
	}

	for _, h := range have {
		if !slices.Contains(want, h) {
			t.Errorf("actionlint.yaml ignores %s, which no decision names", h)
		}
	}
}
