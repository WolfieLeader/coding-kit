package terraform

import (
	"bufio"
	"flag"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
)

var update = flag.Bool("update", false, "rewrite tflint/*.hcl from rules/*.yaml")

func built(t *testing.T) *Kit {
	t.Helper()

	k, err := Built()
	if err != nil {
		t.Fatalf("load the kit: %v", err)
	}

	return k
}

// TestEveryRuleIsDecided compares each ruleset's decisions with the rule
// names its pinned binary reports, in testdata/rules (refresh-rules.sh writes
// them): a rule the binary added, or one it dropped, fails here.
func TestEveryRuleIsDecided(t *testing.T) {
	t.Parallel()

	k := built(t)

	files, err := filepath.Glob("testdata/rules/*.txt")
	if err != nil || len(files) != len(k.Rulesets) {
		t.Fatalf("want one rule list per ruleset in testdata/rules, have %v (%v)", files, err)
	}

	for _, file := range files {
		data, readErr := os.ReadFile(file)
		if readErr != nil {
			t.Fatal(readErr)
		}

		lines := strings.Split(strings.TrimSpace(string(data)), "\n")
		name := strings.TrimSuffix(filepath.Base(file), ".txt")

		r := k.Rulesets[name]
		if r == nil {
			t.Errorf("%s: no rules/%s.yaml", file, name)

			continue
		}

		version := r.Version
		if r.Bundled {
			version += "-bundled"
		}

		if want := "# " + name + " " + version; lines[0] != want {
			t.Errorf("%s was made from %q, and rules/%s.yaml decides %s: run refresh-rules.sh and decide the difference", file, lines[0], name, version)
		}

		binary, decided := lines[1:], r.Rules()
		for _, rule := range binary {
			if !slices.Contains(decided, rule) {
				t.Errorf("%s: %s is not decided", name, rule)
			}
		}

		for _, rule := range decided {
			if !slices.Contains(binary, rule) {
				t.Errorf("%s: %s is decided and the release has no such rule", name, rule)
			}
		}
	}
}

// TestPinsMatchTools checks that kits/repo/tools/tools.tsv installs the releases the
// kit decides.
func TestPinsMatchTools(t *testing.T) {
	t.Parallel()

	k := built(t)

	f, err := os.Open("../repo/tools/tools.tsv")
	if err != nil {
		t.Fatal(err)
	}

	t.Cleanup(func() {
		if err := f.Close(); err != nil {
			t.Error(err)
		}
	})

	pinned := map[string]string{}

	for s := bufio.NewScanner(f); s.Scan(); {
		if fields := strings.Split(s.Text(), "\t"); len(fields) > 2 && !strings.HasPrefix(fields[0], "#") {
			pinned[fields[0]] = fields[1]
		}
	}

	want := map[string]string{"tflint": k.TFLint}
	for name, e := range k.Engines {
		want[name] = e.Version
	}

	for name, r := range k.Rulesets {
		if !r.Bundled {
			want["tflint-ruleset-"+name] = r.Version
		}
	}

	for _, tool := range slices.Sorted(maps.Keys(want)) {
		if pinned[tool] != want[tool] {
			t.Errorf("kits/repo/tools/tools.tsv pins %s at %q, and the kit decides %q", tool, pinned[tool], want[tool])
		}
	}
}

// render writes the TFLint configuration of a ruleset: its plugin, and each
// rule it turns on, which no tflint-ignore comment silences. terraform.hcl
// also holds the config block, which turns every other rule off; a project
// appends the file of each cloud ruleset to it.
func render(r *Ruleset) string {
	var b strings.Builder

	file := "tflint/" + r.Name + ".hcl"
	if r.Bundled {
		fmt.Fprintf(&b, "# The TFLint configuration of the coding-kit Terraform kit: every rule of the %s ruleset\n", r.Name)
		fmt.Fprintf(&b, "# built into TFLint, decided in kits/terraform/rules/%s.yaml, where each reason is. A project\n", r.Name)
		b.WriteString("# writes its .tflint.hcl from this file and the file of each cloud ruleset it uses:\n")
	} else {
		fmt.Fprintf(&b, "# The tflint-ruleset-%s part of the coding-kit Terraform kit's TFLint configuration: every\n", r.Name)
		fmt.Fprintf(&b, "# rule decided in kits/terraform/rules/%s.yaml, where each reason is. A project appends it\n", r.Name)
		b.WriteString("# to the kit's terraform.hcl in its .tflint.hcl:\n")
	}

	b.WriteString("#   cat terraform.hcl aws.hcl > .tflint.hcl\n")
	b.WriteString("# A rule is on here or off, and no tflint-ignore comment silences one that is on. To turn one\n")
	b.WriteString("# off, set enabled = false in .tflint.hcl and say why beside it.\n")
	fmt.Fprintf(&b, "# Generated: go test ./kits/terraform -run TestTFLintConfig -update writes %s.\n", file)

	if r.Bundled {
		b.WriteString("\nconfig {\n  disabled_by_default = true\n  call_module_type    = \"local\"\n}\n")
	}

	fmt.Fprintf(&b, "\nplugin %q {\n  enabled = true\n", r.Name)

	if !r.Bundled {
		fmt.Fprintf(&b, "  version = %q\n  source  = %q\n", r.Version, r.Source)
	}

	b.WriteString("}\n")

	for _, rule := range r.On() {
		fmt.Fprintf(&b, "\nrule %q {\n  enabled   = true\n  ignorable = false\n", rule)

		for _, key := range slices.Sorted(maps.Keys(r.Settings[rule])) {
			value := fmt.Sprint(r.Settings[rule][key])
			if s, ok := r.Settings[rule][key].(string); ok {
				value = strconv.Quote(s)
			}

			fmt.Fprintf(&b, "  %s = %s\n", key, value)
		}

		b.WriteString("}\n")
	}

	return b.String()
}

// TestTFLintConfig holds tflint/<ruleset>.hcl to the decisions of
// rules/<ruleset>.yaml: -update rewrites them.
func TestTFLintConfig(t *testing.T) {
	t.Parallel()

	k := built(t)

	files, err := filepath.Glob("tflint/*.hcl")
	if err != nil {
		t.Fatal(err)
	}

	if len(files) != len(k.Rulesets) && !*update {
		t.Errorf("tflint/ holds %v, want one file per ruleset of rules/", files)
	}

	for _, name := range slices.Sorted(maps.Keys(k.Rulesets)) {
		file := filepath.Join("tflint", name+".hcl")
		want := render(k.Rulesets[name])

		if *update {
			if err = os.MkdirAll("tflint", 0o750); err != nil {
				t.Fatal(err)
			}

			if err = os.WriteFile(file, []byte(want), 0o600); err != nil {
				t.Fatal(err)
			}

			continue
		}

		got, err := os.ReadFile(file)
		if err != nil || string(got) != want {
			t.Errorf("%s does not apply rules/%s.yaml (%v): run go test ./kits/terraform -run TestTFLintConfig -update", file, name, err)
		}
	}
}

// TestScriptMatchesDecisions holds check-terraform.ts to decisions.yaml: the
// checks it runs, each engine's registry, and the default platforms.
func TestScriptMatchesDecisions(t *testing.T) {
	t.Parallel()

	k := built(t)

	data, err := os.ReadFile(filepath.Join("scripts", "check-terraform.ts"))
	if err != nil {
		t.Fatal(err)
	}

	script := string(data)

	block := regexp.MustCompile(`(?s)const CHECKS: readonly Check\[\] = \[(.*?)\];`).FindStringSubmatch(script)
	if block == nil {
		t.Fatal("check-terraform.ts has no CHECKS list")
	}

	var got []string
	for _, m := range regexp.MustCompile(`"([a-z-]+)"`).FindAllStringSubmatch(block[1], -1) {
		got = append(got, m[1])
	}

	want := make([]string, 0, len(k.Checks))
	for _, c := range k.Checks {
		want = append(want, c.ID)
	}

	slices.Sort(got)
	slices.Sort(want)

	if !slices.Equal(got, want) {
		t.Errorf("check-terraform.ts runs %v, and decisions.yaml decides %v", got, want)
	}

	for name, e := range k.Engines {
		if !strings.Contains(script, fmt.Sprintf("  %s: %q,\n", e.Binary, e.Registry)) {
			t.Errorf("check-terraform.ts does not read %s's registry as %s for --engine=%s", name, e.Registry, e.Binary)
		}
	}

	platforms := fmt.Sprintf("const DEFAULT_PLATFORMS = [%s];", `"`+strings.Join(k.Platforms, `", "`)+`"`)
	if !strings.Contains(script, platforms) {
		t.Errorf("check-terraform.ts does not hold %s", platforms)
	}
}
