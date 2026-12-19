package githubactions

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json/v2"
	"errors"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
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
		Checks:         []Rule{{Name: "a", State: "on", Online: true, Why: "x"}},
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
	} {
		if err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("validate() = %v, want it to say %s", err, want)
		}
	}
}

// TestToolsArePinned checks that tools/tools.tsv installs the releases the
// decisions are about.
func TestToolsArePinned(t *testing.T) {
	t.Parallel()

	k := load(t)

	data, err := os.ReadFile(filepath.Join("..", "..", "tools", "tools.tsv"))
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
			t.Errorf("tools/tools.tsv pins %s at %v, and decisions.yaml at %s", tool, got, want)
		}
	}
}

// TestZizmorConfig reads back the settings zizmor gets.
func TestZizmorConfig(t *testing.T) {
	t.Parallel()

	k := load(t)

	config, err := k.ZizmorConfig()
	if err != nil {
		t.Fatal(err)
	}

	var got struct {
		Rules map[string]struct {
			Disable bool           `yaml:"disable"`
			Config  map[string]any `yaml:"config"`
		} `yaml:"rules"`
	}
	if err = yaml.Unmarshal([]byte(config), &got); err != nil {
		t.Fatal(err)
	}

	for _, a := range k.Audits {
		r := got.Rules[a.Name]
		if r.Disable == a.On() {
			t.Errorf("%s: disable is %t, and the audit is %s", a.Name, r.Disable, a.State)
		}

		if (r.Config != nil) != (k.ZizmorSettings[a.Name] != nil) {
			t.Errorf("%s: settings %v, want %v", a.Name, r.Config, k.ZizmorSettings[a.Name])
		}
	}

	// Verify the checked-in copyable zizmor.yml stays semantically aligned with decisions.yaml.
	checkedIn, err := os.ReadFile("zizmor.yml")
	if err != nil {
		t.Fatalf("read zizmor.yml: %v", err)
	}
	var fileCfg struct {
		Rules map[string]struct {
			Disable bool           `yaml:"disable"`
			Config  map[string]any `yaml:"config"`
		} `yaml:"rules"`
	}
	if err = yaml.Unmarshal(checkedIn, &fileCfg); err != nil {
		t.Fatalf("parse zizmor.yml: %v", err)
	}
	for _, a := range k.Audits {
		r, present := fileCfg.Rules[a.Name]
		if !a.On() && (!present || !r.Disable) {
			t.Errorf("zizmor.yml missing disable: true for off audit %s", a.Name)
		}
		if a.On() && present && r.Disable {
			t.Errorf("zizmor.yml disables active audit %s", a.Name)
		}
	}
}

// fixture is one file of testdata/fixtures, with where it goes in the
// repository the test makes and what goes with it. Its first lines may say:
//
//	# path: .github/dependabot.yml   where it goes; a workflow by default
//	# with: .github/workflows/x.yml  a file of fixtures/shared that goes with it
//	# lift: update-bot               a rule the project lifts in this file
type fixture struct {
	file, rule, path string
	with, lift       []string
}

func fixtures(t *testing.T, kind string) []fixture {
	t.Helper()

	entries, err := os.ReadDir(filepath.Join("testdata", "fixtures", kind))
	if err != nil {
		t.Fatal(err)
	}

	var out []fixture

	for _, entry := range entries {
		name := entry.Name()
		rule, _, _ := strings.Cut(strings.TrimSuffix(name, path.Ext(name)), ".")
		f := fixture{file: filepath.Join("testdata", "fixtures", kind, name), rule: rule, path: ".github/workflows/" + name}

		data, err := os.ReadFile(f.file)
		if err != nil {
			t.Fatal(err)
		}

		for scanner := bufio.NewScanner(bytes.NewReader(data)); scanner.Scan(); {
			line := strings.TrimPrefix(strings.TrimPrefix(scanner.Text(), "# "), "// ")
			key, value, ok := strings.Cut(line, ": ")

			switch {
			case !ok || line == scanner.Text():
			case key == "path":
				f.path = value

				continue
			case key == "with":
				f.with = append(f.with, value)

				continue
			case key == "lift":
				f.lift = append(f.lift, value)

				continue
			}

			break
		}

		out = append(out, f)
	}

	return out
}

// run is a Runner for the tests: the tools run in dir.
func run(dir string) Runner {
	return func(ctx context.Context, env []string, input, name string, args ...string) (string, string, error) {
		var stdout, stderr bytes.Buffer

		cmd := exec.CommandContext(ctx, name, args...)
		cmd.Dir = dir
		cmd.Env = append(os.Environ(), env...)
		cmd.Stdin = strings.NewReader(input)
		cmd.Stdout, cmd.Stderr = &stdout, &stderr

		err := cmd.Run()

		return stdout.String(), stderr.String(), err
	}
}

// findings writes the fixture into a new folder as a repository holds it,
// and returns what every step of the kit finds there: actionlint, zizmor
// offline, the kit's own checks, and zizmor online when online is set.
func (f fixture) findings(t *testing.T, k *Kit, online bool) []Finding {
	t.Helper()

	dir := t.TempDir()
	// actionlint finds the repository's own reusable workflows from the
	// folder that holds .git.
	if err := os.Mkdir(filepath.Join(dir, ".git"), 0o750); err != nil {
		t.Fatal(err)
	}

	files := []string{f.path}
	put := func(from, to string) {
		data, err := os.ReadFile(from)
		if err != nil {
			t.Fatal(err)
		}

		if err = os.MkdirAll(filepath.Join(dir, path.Dir(to)), 0o750); err != nil {
			t.Fatal(err)
		}

		if err = os.WriteFile(filepath.Join(dir, to), data, 0o600); err != nil {
			t.Fatal(err)
		}
	}

	put(f.file, f.path)

	for _, with := range f.with {
		put(filepath.Join("testdata", "fixtures", "shared", path.Base(with)), with)
		files = append(files, with)
	}

	project := "github-actions:\n  exceptions:\n"
	for _, rule := range f.lift {
		project += "    - rule: " + rule + "\n      path: ^" + regexp.QuoteMeta(f.path) + "$\n      why: The test lifts it to reach the rule it is about.\n"
	}

	p, err := k.ParseProject([]byte(project))
	if err != nil {
		t.Fatal(err)
	}

	ctx, runner := t.Context(), run(dir)

	var all []Finding

	add := func(found []Finding, err error) {
		t.Helper()

		if err != nil {
			t.Fatal(err)
		}

		all = append(all, found...)
	}

	if workflows := slices.DeleteFunc(slices.Clone(files), func(f string) bool { return !Workflow(f) }); len(workflows) > 0 {
		add(k.Lint(ctx, runner, p, workflows))
	}

	if audited := slices.DeleteFunc(slices.Clone(files), func(f string) bool { return !ZizmorInput(f) }); len(audited) > 0 {
		add(k.Audit(ctx, runner, p, audited, false, nil))

		if online {
			add(k.Audit(ctx, runner, p, audited, true, []string{"GH_TOKEN=" + token(t)}))
		}
	}

	found, err := k.Check(os.DirFS(dir), p, files)
	if errors.Is(err, ErrNothing) {
		err = nil
	}

	add(found, err)

	return all
}

// token is the GitHub token the online audits use.
func token(t *testing.T) string {
	t.Helper()

	if v := os.Getenv("GH_TOKEN"); v != "" {
		return v
	}

	out, err := exec.CommandContext(t.Context(), "gh", "auth", "token").Output()
	if err != nil {
		t.Fatalf("zizmor's online audits need a GitHub token: set GH_TOKEN or log in with gh auth login: %v", err)
	}

	return strings.TrimSpace(string(out))
}

// TestFixtures runs every step of the kit over each fixture: each file in
// flagged/ must give a finding of the rule it is named after, and each file
// in clean/ none at all. Every rule that is on has both. The online audits
// run with KIT_ONLINE=1.
func TestFixtures(t *testing.T) {
	t.Parallel()

	k := load(t)
	online := os.Getenv("KIT_ONLINE") == "1"

	flagged, clean := fixtures(t, "flagged"), fixtures(t, "clean")

	for _, rules := range [][]Rule{k.Audits, k.Checks, k.Own} {
		for _, r := range rules {
			for kind, set := range map[string][]fixture{"flagged": flagged, "clean": clean} {
				has := slices.ContainsFunc(set, func(f fixture) bool { return f.rule == r.Name })
				if has != r.On() {
					t.Errorf("%s is %s, and testdata/fixtures/%s has a fixture for it: %t", r.Name, r.State, kind, has)
				}
			}
		}
	}

	for _, f := range append(flagged, clean...) {
		r, known := k.rule(f.rule)
		if !known {
			t.Errorf("%s is named after no rule", f.file)

			continue
		}

		if r.Online && !online {
			continue
		}

		t.Run(f.file, func(t *testing.T) {
			t.Parallel()

			found := f.findings(t, k, r.Online)

			if strings.Contains(f.file, "flagged") {
				if !slices.ContainsFunc(found, func(x Finding) bool { return x.Rule == f.rule }) {
					t.Errorf("no %s finding; found:\n%s", f.rule, joined(found))
				}

				return
			}

			if len(found) > 0 {
				t.Errorf("a clean fixture has findings:\n%s", joined(found))
			}
		})
	}
}

// TestGapsStillApply runs the clean fixtures named <check>.gap-<what>.yml
// without the kit's actionlint gaps: each finding there must be one a gap
// drops, and each gap must drop one, so a gap goes once actionlint reads the
// syntax.
func TestGapsStillApply(t *testing.T) {
	t.Parallel()

	k := load(t)
	gapless := *k
	gapless.Gaps = nil
	used := make([]bool, len(k.Gaps))

	for _, f := range fixtures(t, "clean") {
		if !strings.Contains(f.file, ".gap-") {
			continue
		}

		for _, x := range f.findings(t, &gapless, false) {
			i := slices.IndexFunc(k.Gaps, func(g Gap) bool { return g.Check == x.Rule && g.match.MatchString(x.Message) })
			if i < 0 {
				t.Errorf("%s: no gap drops %s", f.file, x)

				continue
			}

			used[i] = true
		}
	}

	for i, g := range k.Gaps {
		if !used[i] {
			t.Errorf("actionlint gap %d (%s: %s) drops nothing in the gap fixtures: remove it, or add the fixture", i+1, g.Check, g.Match)
		}
	}
}

func joined(found []Finding) string {
	out := make([]string, 0, len(found))
	for _, f := range found {
		out = append(out, f.String())
	}

	return strings.Join(out, "\n")
}

// TestZizmorFindings reads zizmor's JSON: the persona of each finding
// against its audit's decision, and the primary location.
func TestZizmorFindings(t *testing.T) {
	t.Parallel()

	k := load(t)

	// zizmor 1.33.1 --format json, cut down to the fields the kit reads.
	finding := func(ident, persona string, row, column int) string {
		return `{"ident":"` + ident + `","desc":"d","determinations":{"persona":"` + persona + `"},"locations":[` +
			`{"symbolic":{"key":{"Local":{"verbatim_path":"./.github/workflows/ci.yml"}},"annotation":"a","kind":"Related"},` +
			`"concrete":{"location":{"start_point":{"row":0,"column":0}}}},` +
			`{"symbolic":{"key":{"Local":{"verbatim_path":"./.github/workflows/ci.yml"}},"annotation":"a","kind":"Primary"},` +
			`"concrete":{"location":{"start_point":{"row":` + strconv.Itoa(row) + `,"column":` + strconv.Itoa(column) + `}}}}]}`
	}

	var found []zizmorFinding
	if err := json.Unmarshal([]byte("["+
		finding("template-injection", "Auditor", 20, 99)+","+
		finding("template-injection", "Auditor", 20, 23)+","+
		finding("template-injection", "Auditor", 20, 23)+","+
		finding("misfeature", "Auditor", 3, 0)+","+
		finding("anonymous-definition", "Pedantic", 1, 0)+","+
		finding("concurrency-limits", "Pedantic", 2, 0)+","+
		finding("impostor-commit", "Regular", 5, 0)+","+
		finding("unpinned-uses", "Regular", 8, 0)+"]"), &found); err != nil {
		t.Fatal(err)
	}

	want := ".github/workflows/ci.yml:3:1: concurrency-limits: a (d)\n" +
		".github/workflows/ci.yml:9:1: unpinned-uses: a (d)\n" +
		".github/workflows/ci.yml:21:24: template-injection: a (d)\n" +
		".github/workflows/ci.yml:21:100: template-injection: a (d)"
	if got := joined(sortFindings(k.zizmorFindings(found, false))); got != want {
		t.Errorf("offline findings:\n%s\nwant\n%s", got, want)
	}

	if got := joined(k.zizmorFindings(found, true)); got != ".github/workflows/ci.yml:6:1: impostor-commit: a (d)" {
		t.Errorf("online findings:\n%s", got)
	}
}

// TestParseProject refuses an exception that lifts nothing the kit reports,
// everywhere, or without a reason.
func TestParseProject(t *testing.T) {
	t.Parallel()

	k := load(t)

	for _, tt := range []struct{ name, yaml, want string }{
		{"no section", "go:\n  role: cli\n", ""},
		{"empty", "", ""},
		{"labels", "github-actions:\n  runner-labels: [builder]\n  config-variables: [APP_ID]\n", ""},
		{"an exception", "github-actions:\n  exceptions:\n    - rule: artipacked\n      path: ^\\.github/workflows/release\\.yml$\n      why: The release job pushes the tag it makes.\n", ""},
		{"a rule that is off", "github-actions:\n  exceptions:\n    - rule: self-hosted-runner\n      path: x\n      why: The runner is ours, as planned.\n", "no rule the GitHub Actions kit has on"},
		{"no such rule", "github-actions:\n  exceptions:\n    - rule: nope\n      path: x\n      why: The runner is ours, as planned.\n", "no rule the GitHub Actions kit has on"},
		{"no path", "github-actions:\n  exceptions:\n    - rule: artipacked\n      why: The release job pushes the tag.\n", "path is missing"},
		{"every path", "github-actions:\n  exceptions:\n    - rule: artipacked\n      path: .*\n      why: The release job pushes the tag.\n", "matches every file"},
		{"no reason", "github-actions:\n  exceptions:\n    - rule: artipacked\n      path: x\n      why: because\n", "why must say"},
		{"a misspelled key", "github-actions:\n  runner-label: [builder]\n", "runner-label"},
	} {
		_, err := k.ParseProject([]byte(tt.yaml))
		if (err == nil) != (tt.want == "") || err != nil && !strings.Contains(err.Error(), tt.want) {
			t.Errorf("%s: ParseProject() = %v, want %q", tt.name, err, tt.want)
		}
	}
}

// TestLiftReportsUnusedExceptions keeps an exception from outliving its
// finding, and leaves another step's exception to that step.
func TestLiftReportsUnusedExceptions(t *testing.T) {
	t.Parallel()

	k := load(t)

	p, err := k.ParseProject([]byte("github-actions:\n  exceptions:\n" +
		"    - rule: timeout-minutes\n      path: ^\\.github/workflows/a\\.yml$\n      why: The job is a matrix of one.\n" +
		"    - rule: timeout-minutes\n      path: ^\\.github/workflows/b\\.yml$\n      why: The job is a matrix of one.\n" +
		"    - rule: artipacked\n      path: ^\\.github/workflows/b\\.yml$\n      why: The job pushes the tag.\n"))
	if err != nil {
		t.Fatal(err)
	}

	found, unused := p.lift([]Finding{
		{File: ".github/workflows/a.yml", Rule: "timeout-minutes"},
		{File: ".github/workflows/c.yml", Rule: "timeout-minutes"},
	}, func(rule string) bool { return rule == "timeout-minutes" })

	if len(found) != 1 || found[0].File != ".github/workflows/c.yml" {
		t.Errorf("lift() kept %v, want the finding in c.yml", found)
	}

	if len(unused) != 1 || !strings.Contains(unused[0].Error(), "exception 2 lifts nothing") {
		t.Errorf("lift() unused = %v, want exception 2 alone", unused)
	}
}

// TestTimeouts reads jobs as GitHub does: a reusable workflow call takes no
// timeout, and a YAML merge can bring one in.
func TestTimeouts(t *testing.T) {
	t.Parallel()

	workflow := "on: push\n" +
		"x-defaults: &defaults\n  runs-on: ubuntu-24.04\n  timeout-minutes: 5\n" +
		"jobs:\n" +
		"  merged:\n    <<: *defaults\n    steps:\n      - run: make\n" +
		"  call:\n    uses: ./.github/workflows/b.yml\n" +
		"  set:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 5\n    steps:\n      - run: make\n" +
		"  missing:\n    runs-on: ubuntu-24.04\n    steps:\n      - run: make\n"

	found := timeouts(".github/workflows/a.yml", []byte(workflow))
	if len(found) != 1 || found[0].Line != 17 || !strings.Contains(found[0].Message, `"missing"`) {
		t.Errorf("timeouts() = %v, want the job named missing at line 17", found)
	}

	if found := timeouts("x.yml", []byte(": not yaml [")); found != nil {
		t.Errorf("timeouts() of a broken file = %v, want nothing: actionlint reports it", found)
	}
}
