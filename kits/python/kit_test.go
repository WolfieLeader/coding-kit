package python

import (
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func load(t *testing.T) *Kit {
	t.Helper()

	k, err := Load()
	if err != nil {
		t.Fatalf("load the kit: %v", err)
	}

	return k
}

func read(t *testing.T, name string) string {
	t.Helper()

	data, err := os.ReadFile(name)
	if err != nil {
		t.Fatal(err)
	}

	return string(data)
}

// list reads a rule list of testdata/rules: one rule a line, then words about it.
func list(t *testing.T, name string) map[string]string {
	t.Helper()

	rules := map[string]string{}

	for line := range strings.Lines(read(t, "testdata/rules/"+name)) {
		rule, note, _ := strings.Cut(strings.TrimSpace(line), " ")
		rules[rule] = note
	}

	return rules
}

// toolRules asks a tool for its rules, each with its documentation: Ruff by
// code, or by name where a rule has none, and ty by name.
func toolRules(t *testing.T, tool string, args ...string) map[string]string {
	t.Helper()

	out, err := exec.CommandContext(t.Context(), tool, append(args, "--output-format", "json")...).Output()
	if err != nil {
		t.Fatalf("%s: %v: kits/repo/tools/README.md says how to install it", tool, err)
	}

	var found []struct {
		Code          *string `json:"code"`
		Name          string  `json:"name"`
		Explanation   string  `json:"explanation"`
		Documentation string  `json:"documentation"`
	}

	decode(t, tool, out, &found)

	rules := map[string]string{}

	for _, r := range found {
		rule := r.Name
		if r.Code != nil {
			rule = *r.Code
		}

		rules[rule] = r.Explanation + r.Documentation
	}

	return rules
}

// TestEveryRuleIsDecided compares the decisions with the rules that the
// installed Ruff and ty have, and with the lists that rules.sh writes. A rule
// that an upgrade adds fails until it is decided, and one that it removes
// fails until its decision goes.
func TestEveryRuleIsDecided(t *testing.T) {
	t.Parallel()

	k := load(t)

	for _, tt := range []struct {
		tool   string
		args   []string
		groups []Group
	}{
		{"ruff", []string{"rule", "--all"}, k.ruffGroups()},
		{"ty", []string{"explain", "rule"}, k.Ty},
	} {
		var decided []string
		for _, g := range tt.groups {
			decided = append(decided, g.Rules...)
		}

		for where, has := range map[string]map[string]string{
			"the installed " + tt.tool:           toolRules(t, tt.tool, tt.args...),
			"testdata/rules/" + tt.tool + ".txt": list(t, tt.tool+".txt"),
		} {
			for rule := range has {
				if !slices.Contains(decided, rule) {
					t.Errorf("%s has the rule %s, and %s.yaml does not decide it", where, rule, tt.tool)
				}
			}

			for _, rule := range decided {
				if _, ok := has[rule]; !ok {
					t.Errorf("%s.yaml decides %s, and %s has no such rule", tt.tool, rule, where)
				}
			}
		}
	}
}

// TestOnlyStableRulesAreOn: Ruff ignores a preview rule in a profile that
// sets no `preview`, and refuses a removed one.
func TestOnlyStableRulesAreOn(t *testing.T) {
	t.Parallel()

	listed := list(t, "ruff.txt")

	for _, role := range Roles() {
		for _, rule := range load(t).RuffOn(role) {
			if status := listed[rule]; !strings.HasSuffix(status, " stable") {
				t.Errorf("%s is on in the %s profile, and Ruff lists it as %q", rule, role, status)
			}
		}
	}
}

// TestProfilesAreRendered holds the generated files to the YAML.
func TestProfilesAreRendered(t *testing.T) {
	t.Parallel()

	files, err := load(t).Files()
	if err != nil {
		t.Fatal(err)
	}

	for name, want := range files {
		if read(t, name) != string(want) {
			t.Errorf("%s is not what the YAML says: run `go run ./cmd/render` in kits/python", name)
		}
	}

	found, err := filepath.Glob("profiles/*")
	if err != nil {
		t.Fatal(err)
	}

	for _, name := range found {
		if _, ok := files[name]; !ok {
			t.Errorf("%s is no profile that the kit renders", name)
		}
	}
}

// TestPins: tools.tsv installs the releases that the decisions are made for,
// and the tools that these tests run are those.
func TestPins(t *testing.T) {
	t.Parallel()

	k := load(t)
	tsv := read(t, "../repo/tools/tools.tsv")

	for tool, want := range map[string]string{"uv": k.Releases.UV, "ruff": k.Releases.Ruff, "ty": k.Releases.Ty} {
		rows := 0

		for line := range strings.Lines(tsv) {
			if fields := strings.Split(line, "\t"); fields[0] == tool {
				rows++

				if got := strings.TrimPrefix(fields[1], "v"); got != want {
					t.Errorf("tools.tsv installs %s %s, and decisions.yaml says %s", tool, got, want)
				}
			}
		}

		if rows != 2 {
			t.Errorf("tools.tsv has %d rows for %s, want one for amd64 and one for arm64", rows, tool)
		}

		out, err := exec.CommandContext(t.Context(), tool, "--version").Output()
		if err != nil {
			t.Fatalf("%s: %v", tool, err)
		}

		if got := strings.Fields(string(out))[1]; got != want {
			t.Errorf("%s is %s, and decisions.yaml says %s: kits/repo/tools/README.md says how to install it", tool, got, want)
		}
	}
}

// TestCheckRefuses breaks the kit in one place at a time.
func TestCheckRefuses(t *testing.T) {
	t.Parallel()

	for _, tt := range []struct {
		name, want string
		breaks     func(k *Kit)
	}{
		{"a release line", `python is "4", want a release line`, func(k *Kit) { k.Releases.Python = "4" }},
		{"a version", `ty is "1", want a release`, func(k *Kit) { k.Releases.Ty = "1" }},
		{"a state", `S999 has state "maybe"`, func(k *Kit) { add(k, Group{State: "maybe", Why: "A reason.", Rules: []string{"S999"}}) }},
		{"a reason", "the reason for S999 is not a sentence", func(k *Kit) { add(k, Group{State: stateOn, Why: "bad", Rules: []string{"S999"}}) }},
		{"an empty group", "a group has no rules", func(k *Kit) { add(k, Group{State: stateOn, Why: "A reason."}) }},
		{"a second decision", "S999 is decided twice", func(k *Kit) { add(k, Group{State: stateOn, Why: "A reason.", Rules: []string{"S999", "S999"}}) }},
		{"a layer", `S999 names the layer "job"`, func(k *Kit) {
			add(k, Group{State: stateOn, Layers: []string{"job"}, Why: "A reason.", Rules: []string{"S999"}})
		}},
		{"layers of a rule that is off", "S999 is off, so it has no layers", func(k *Kit) {
			add(k, Group{State: stateOff, Layers: []string{"cli"}, Why: "A reason.", Rules: []string{"S999"}})
		}},
		{"an owner of a rule that is on", "S999 is on, so nothing else owns it", func(k *Kit) {
			add(k, Group{State: stateOn, Owner: []string{"B011"}, Why: "A reason.", Rules: []string{"S999"}})
		}},
		{"an owner that is off", "[S999] is left to S101, which is off", func(k *Kit) {
			add(k, Group{State: stateOff, Owner: []string{"S101"}, Why: "A reason.", Rules: []string{"S999"}})
		}},
		{"an owner that one profile has", "[S999] is left to T201, which is off in the cli profile", func(k *Kit) {
			add(k, Group{State: stateOff, Owner: []string{"T201"}, Why: "A reason.", Rules: []string{"S999"}})
		}},
		{"a name that two picks ban", "flask is banned by http-server and by web", func(k *Kit) {
			k.Picks = append(k.Picks, Pick{ID: "web", Job: "x", Use: "y", Why: "A reason.", Ban: []string{"flask"}, Keep: []string{"z"}})
		}},
		{"a pick without a name it keeps", "web needs a name it bans and one it keeps", func(k *Kit) {
			k.Picks = append(k.Picks, Pick{ID: "web", Job: "x", Use: "y", Why: "A reason.", Ban: []string{"x"}})
		}},
		{"a check of its own", "python-ssrf is decided twice", func(k *Kit) {
			k.Own = append(k.Own, Check{Rule: "python-ssrf", State: stateOn, Why: "A reason."})
		}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			k := load(t)
			tt.breaks(k)

			if err := k.check(); err == nil || !strings.Contains(err.Error(), tt.want) {
				t.Errorf("got %v, want an error that says %q", err, tt.want)
			}
		})
	}
}

func add(k *Kit, g Group) { k.Ty = append(k.Ty, g); k.Ruff["test"] = append(k.Ruff["test"], g) }
