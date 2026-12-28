package githubactions

import (
	"bufio"
	"bytes"
	"encoding/json/v2"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// fixture is one file of testdata/fixtures, with where it goes in the
// repository the test makes and what goes with it. Its first lines may say:
//
//	# path: .github/dependabot.yml   where it goes; a workflow by default
//	# with: .github/workflows/x.yml  a file of fixtures/shared that goes with it
//	# lift: update-bot               a rule whose findings the test drops here
//	# want: commit of                text the flagged finding's message holds
type fixture struct {
	file, rule, path, want string
	with, lift             []string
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
			case key == "want":
				f.want = value

				continue
			}

			break
		}

		out = append(out, f)
	}

	return out
}

// finding is one thing a tool or the script reports.
type finding struct {
	file          string
	line          int
	rule, message string
}

func (f finding) String() string {
	return fmt.Sprintf("%s:%d: %s: %s", f.file, f.line, f.rule, f.message)
}

// findings writes the fixture into a new repository and runs there what a
// project runs: actionlint with the kit's actionlint.yaml (unless settings is
// false), zizmor with the kit's zizmor.yml (online when online is set), and
// scripts/check-workflows.ts. It returns their findings, less those of the
// rules the fixture lifts.
func (f fixture) findings(t *testing.T, online, settings bool) []finding {
	t.Helper()

	dir := t.TempDir()
	// actionlint finds the repository from the folder that holds .git.
	if err := os.Mkdir(filepath.Join(dir, ".git"), 0o750); err != nil {
		t.Fatal(err)
	}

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
	put("zizmor.yml", "zizmor.yml")

	if settings {
		put("actionlint.yaml", ".github/actionlint.yaml")
	}

	files := []string{f.path}

	for _, with := range f.with {
		put(filepath.Join("testdata", "fixtures", "shared", path.Base(with)), with)
		files = append(files, with)
	}

	var all []finding

	// Each tool refuses a repository with nothing for it to read.
	if slices.ContainsFunc(files, func(f string) bool { return strings.HasPrefix(f, ".github/workflows/") }) {
		all = append(all, lint(t, dir)...)
	}

	if slices.ContainsFunc(files, func(f string) bool {
		return strings.HasPrefix(f, ".github/workflows/") || strings.HasPrefix(f, ".github/actions/") || strings.HasPrefix(f, ".github/dependabot.")
	}) {
		all = append(all, audit(t, dir, online)...)
	}

	all = append(all, checkWorkflows(t, dir)...)

	return slices.DeleteFunc(all, func(x finding) bool { return slices.Contains(f.lift, x.rule) })
}

// rule finds a decided rule by its name.
func rule(k *Kit, name string) (Rule, bool) {
	for _, rules := range [][]Rule{k.Audits, k.Checks, k.Own} {
		if i := slices.IndexFunc(rules, func(r Rule) bool { return r.Name == name }); i >= 0 {
			return rules[i], true
		}
	}

	return Rule{}, false
}

// run runs a tool in dir and returns what it printed on stdout, failing the
// test when it cannot start or exits with a code it does not use for findings.
func run(t *testing.T, dir string, env []string, findings int, name string, args ...string) string {
	t.Helper()

	var out, errOut bytes.Buffer

	cmd := exec.CommandContext(t.Context(), name, args...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), env...)
	cmd.Stdout, cmd.Stderr = &out, &errOut

	err := cmd.Run()

	var exit *exec.ExitError
	if err != nil && (!errors.As(err, &exit) || exit.ExitCode() != findings) {
		t.Fatalf("%s: %v\n%s%s", name, err, out.String(), errOut.String())
	}

	return out.String()
}

// lint runs actionlint as the kit's README says, in JSON.
func lint(t *testing.T, dir string) []finding {
	t.Helper()

	// 1: it found something (docs/usage.md, Exit status).
	stdout := run(t, dir, nil, 1, "actionlint", "-pyflakes=", "-no-color", "-format", "{{json .}}")

	var found []struct {
		Message  string `json:"message"`
		Filepath string `json:"filepath"`
		Line     int    `json:"line"`
		Kind     string `json:"kind"`
	}
	if strings.TrimSpace(stdout) != "" {
		if err := json.Unmarshal([]byte(stdout), &found); err != nil {
			t.Fatalf("read actionlint's findings: %v", err)
		}
	}

	out := make([]finding, 0, len(found))
	for _, e := range found {
		out = append(out, finding{e.Filepath, e.Line, e.Kind, e.Message})
	}

	return out
}

// audit runs zizmor as the kit's README says, with the zizmor.yml the
// repository holds, in JSON piped through scripts/check-workflows.ts --zizmor;
// online, with a GitHub token and without --offline.
func audit(t *testing.T, dir string, online bool) []finding {
	t.Helper()

	args := []string{"--config", "zizmor.yml", "--persona=auditor", "--no-ignores", "--strict-collection", "--no-progress", "--no-exit-codes", "--format=json", ".github"}

	var env []string
	if online {
		env = []string{"GH_TOKEN=" + token(t)}
	} else {
		args = append([]string{"--offline"}, args...)
	}

	stdout := run(t, dir, env, 0, "zizmor", args...)

	return script(t, dir, stdout, "--zizmor")
}

// scriptLine is one line check-workflows.ts reports: file:line: rule: message.
var scriptLine = regexp.MustCompile(`^(.+?):([0-9]+): ([a-z-]+): (.+)$`)

// checkWorkflows runs scripts/check-workflows.ts over .github as a project
// runs its copy.
func checkWorkflows(t *testing.T, dir string) []finding {
	t.Helper()

	return script(t, dir, "", ".github")
}

// script runs scripts/check-workflows.ts in dir with stdin as its input. It
// fails the test when the script prints a line that is not a finding, or its
// exit status disagrees with its findings.
func script(t *testing.T, dir, stdin string, args ...string) []finding {
	t.Helper()

	path, err := filepath.Abs(filepath.Join("scripts", "check-workflows.ts"))
	if err != nil {
		t.Fatal(err)
	}

	var errOut bytes.Buffer

	cmd := exec.CommandContext(t.Context(), "node", append([]string{path}, args...)...)
	cmd.Dir = dir
	// More than a pipe holds, so the script must wait for the rest of it.
	cmd.Stdin = strings.NewReader(strings.Repeat(" ", 1<<20) + stdin)
	cmd.Stderr = &errOut

	err = cmd.Run()

	var exit *exec.ExitError
	if err != nil && (!errors.As(err, &exit) || exit.ExitCode() != 1) {
		t.Fatalf("check-workflows.ts %s: %v\n%s", strings.Join(args, " "), err, errOut.String())
	}

	var out []finding

	for line := range strings.Lines(errOut.String()) {
		m := scriptLine.FindStringSubmatch(strings.TrimSuffix(line, "\n"))
		if m == nil {
			t.Errorf("check-workflows.ts printed a line that is not a finding: %q", line)

			continue
		}

		n, _ := strconv.Atoi(m[2])
		out = append(out, finding{m[1], n, m[3], m[4]})
	}

	if (err != nil) != (len(out) > 0) {
		t.Errorf("check-workflows.ts failed %t with findings %v", err != nil, out)
	}

	return out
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

// pinned fails the test when an installed tool is not the release the kit
// decided: another release has other checks.
func pinned(t *testing.T, k *Kit) {
	t.Helper()

	for _, tool := range []struct{ name, flag, want string }{{"actionlint", "-version", k.Actionlint}, {"zizmor", "--version", k.Zizmor}} {
		stdout := run(t, ".", nil, 0, tool.name, tool.flag)

		first, _, _ := strings.Cut(strings.TrimSpace(stdout), "\n")
		if got := strings.TrimPrefix(strings.TrimPrefix(first, tool.name+" "), "v"); got != strings.TrimPrefix(tool.want, "v") {
			t.Fatalf("%s is %s, and the GitHub Actions kit pins %s: kits/repo/tools/README.md says how to install it", tool.name, got, tool.want)
		}
	}
}

// TestFixtures runs what a project runs over each fixture: each file in
// flagged/ must give a finding of the rule it is named after, and each file
// in clean/ none at all. Every rule that is on has both. The online audits
// run with KIT_ONLINE=1.
func TestFixtures(t *testing.T) {
	t.Parallel()

	k := load(t)
	pinned(t, k)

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
		r, known := rule(k, f.rule)
		if !known {
			t.Errorf("%s is named after no rule", f.file)

			continue
		}

		if r.Online && !online {
			continue
		}

		t.Run(f.file, func(t *testing.T) {
			t.Parallel()

			found := f.findings(t, r.Online, true)

			if strings.Contains(f.file, "flagged") {
				if !slices.ContainsFunc(found, func(x finding) bool { return x.rule == f.rule && strings.Contains(x.message, f.want) }) {
					t.Errorf("no %s finding that says %q; found:\n%s", f.rule, f.want, joined(found))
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
// without actionlint.yaml: each finding there must be one a gap matches, and
// each gap must match one, so a gap goes once actionlint reads the syntax.
func TestGapsStillApply(t *testing.T) {
	t.Parallel()

	k := load(t)
	pinned(t, k)

	used := make([]bool, len(k.Gaps))

	for _, f := range fixtures(t, "clean") {
		if !strings.Contains(f.file, ".gap-") {
			continue
		}

		for _, x := range f.findings(t, false, false) {
			i := slices.IndexFunc(k.Gaps, func(g Gap) bool { return g.Check == x.rule && g.match.MatchString(x.message) })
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

func joined(found []finding) string {
	out := make([]string, 0, len(found))
	for _, f := range found {
		out = append(out, f.String())
	}

	return strings.Join(out, "\n")
}

// TestCheckWorkflowsReport holds the script's report line for line: where
// each finding is, the jobs that take no timeout-minutes (a reusable
// workflow call, and an alias of a job checked where it is anchored), the
// keys it does not read (a comment, a block scalar's text, a merge key that
// GitHub refuses), a `with:` that a comment follows, and the order of the
// findings.
func TestCheckWorkflowsReport(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	for name, content := range map[string]string{
		".github/dependabot.yml": "version: 2\n",
		".github/workflows/a.yml": `on: push
jobs:
  base: &base
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
  alias: *base
  call:
    uses: ./.github/workflows/b.yml
  "quoted":
    runs-on: ubuntu-24.04
    "timeout-minutes": 5
    steps:
      - run: echo
  # timeout-minutes: 5
  missing:
    runs-on: ubuntu-24.04
    steps:
      - run: |
          timeout-minutes: 5
  merged:
    <<: *base
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.0
  versions:
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    steps:
      - uses: acme/setup@3d3c42e5aac5ba805825da76410c181273ba90b1
        with: # the version production runs
          node-version: "26" # current
      - uses: acme/setup@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          node-version: 24
  text:
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    services:
      db:
        image: postgres:19
    steps:
      - run: | # a file that isn't this workflow
          services:
            db:
              image: postgres:18

          steps:
            - uses: acme/text@v1
        name: write
      - uses: acme/after@v1
  releases: # what they release, and not a tool
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    steps:
      - uses: getsentry/action-release@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          version: 1.4.0
      - uses: getsentry/action-release@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          version: 2.0.0
      - uses: goreleaser/goreleaser-action@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          version: v2.6
      - uses: goreleaser/goreleaser-action@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          version: v2.7
      - uses: google-github-actions/deploy-appengine@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          version: staging
      - uses: google-github-actions/deploy-appengine@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          version: production
`,
	} {
		if err := os.MkdirAll(filepath.Join(dir, path.Dir(name)), 0o750); err != nil {
			t.Fatal(err)
		}

		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	timeout := ` sets no timeout-minutes, so a hung step holds the runner for 360 minutes: set it a little above the job's longest run`
	want := []string{
		".github/dependabot.yml:1: update-bot: Dependabot version updates: the kit's pick for update pull requests is Renovate, " +
			"self-hosted and run by the project's CI. Move the settings to renovate.json and remove this file; Dependabot alerts and security updates need no file",
		".github/workflows/a.yml:7: pin-parity: the version comment of actions/checkout is v7.0.1 here, and v7.0.0 at .github/workflows/a.yml:25: use one everywhere",
		`.github/workflows/a.yml:17: timeout-minutes: job "missing"` + timeout,
		`.github/workflows/a.yml:22: timeout-minutes: job "merged"` + timeout,
		".github/workflows/a.yml:25: pin-parity: the version comment of actions/checkout is v7.0.0 here, and v7.0.1 at .github/workflows/a.yml:7: use one everywhere",
		".github/workflows/a.yml:32: pin-parity: the node-version of acme/setup is 26 here, and 24 at .github/workflows/a.yml:35: use one everywhere",
		".github/workflows/a.yml:35: pin-parity: the node-version of acme/setup is 24 here, and 26 at .github/workflows/a.yml:32: use one everywhere",
		`.github/workflows/a.yml:51: pin-parity: action "acme/after" is pinned to "v1", not a full commit SHA`,
		".github/workflows/a.yml:64: pin-parity: the version of goreleaser/goreleaser-action is v2.6 here, and v2.7 at .github/workflows/a.yml:67: use one everywhere",
		".github/workflows/a.yml:67: pin-parity: the version of goreleaser/goreleaser-action is v2.7 here, and v2.6 at .github/workflows/a.yml:64: use one everywhere",
	}

	if got := strings.Split(joined(checkWorkflows(t, dir)), "\n"); !slices.Equal(got, want) {
		t.Errorf("check-workflows.ts reported\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

// TestActionlintConfigIgnores runs actionlint over a workflow with a
// credentials finding, a gap and an expression error: without actionlint.yaml
// it reports all three, and with it the expression error alone.
func TestActionlintConfigIgnores(t *testing.T) {
	t.Parallel()

	k := load(t)
	pinned(t, k)

	workflow := `on: push
jobs:
  build:
    runs-on: ubuntu-26.04
    timeout-minutes: 5
    container:
      image: golang:1.27
      credentials:
        username: builder
        password: plain-text
    steps:
      - run: echo "${{ github.nope }}"
`

	for _, tt := range []struct {
		settings bool
		want     []string
	}{{false, []string{"credentials", "expression", "runner-label"}}, {true, []string{"expression"}}} {
		dir := t.TempDir()

		files := map[string]string{".git/HEAD": "", ".github/workflows/a.yml": workflow}
		if tt.settings {
			data, err := os.ReadFile("actionlint.yaml")
			if err != nil {
				t.Fatal(err)
			}

			files[".github/actionlint.yaml"] = string(data)
		}

		for name, content := range files {
			if err := os.MkdirAll(filepath.Join(dir, path.Dir(name)), 0o750); err != nil {
				t.Fatal(err)
			}

			if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o600); err != nil {
				t.Fatal(err)
			}
		}

		var got []string
		for _, x := range lint(t, dir) {
			got = append(got, x.rule)
		}

		slices.Sort(got)

		if !slices.Equal(got, tt.want) {
			t.Errorf("actionlint.yaml in place %t: reported %v, want %v", tt.settings, got, tt.want)
		}
	}
}

// TestSourceCache: the one path that holds source files needs no architecture
// in its key, in a composite action as in a workflow. Any other path does.
func TestSourceCache(t *testing.T) {
	t.Parallel()

	cache := "- uses: actions/cache@55cc8345863c7cc4c66a329aec7e433d2d1c52a9\n"
	step := "      " + cache + "        with:\n          path: ~/src\n          key: all\n"
	dir := t.TempDir()

	for name, content := range map[string]string{
		".github/workflows/a.yml":          "jobs:\n  a:\n    timeout-minutes: 5\n    steps:\n" + step,
		".github/actions/setup/action.yml": "runs:\n  using: composite\n  steps:\n" + step,
	} {
		if err := os.MkdirAll(filepath.Join(dir, path.Dir(name)), 0o750); err != nil {
			t.Fatal(err)
		}

		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	for cached, want := range map[string]int{"~/src": 0, "~/bin": 2} {
		if got := script(t, dir, "", ".github", "--source-cache="+cached); len(got) != want {
			t.Errorf("--source-cache=%s reported %d findings, want %d:\n%s", cached, len(got), want, joined(got))
		}
	}
}

func TestNoWorkflowFiles(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	if err := os.Mkdir(filepath.Join(dir, ".github"), 0o750); err != nil {
		t.Fatal(err)
	}
	if got := joined(checkWorkflows(t, dir)); !strings.Contains(got, "no workflow or action files") {
		t.Errorf("empty scan: %q", got)
	}
}
