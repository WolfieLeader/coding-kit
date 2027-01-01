package docker

import (
	"bytes"
	"context"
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
	"sync"
	"testing"

	"github.com/moby/buildkit/client/llb"
	"github.com/moby/buildkit/client/llb/sourceresolver"
	"github.com/moby/buildkit/frontend/dockerfile/dockerfile2llb"
	"github.com/moby/buildkit/frontend/dockerfile/linter"
	digest "github.com/opencontainers/go-digest"
	ocispecs "github.com/opencontainers/image-spec/specs-go/v1"
)

// finding is one thing hadolint, BuildKit or the script reports.
type finding struct {
	file          string
	line          int
	rule, message string
}

func (f finding) String() string {
	return fmt.Sprintf("%s:%d: %s: %s", f.file, f.line, f.rule, f.message)
}

// run runs a program in dir and returns what it printed, failing the test
// when it cannot start or exits with a code other than 0 or found.
func run(t *testing.T, dir string, found int, name string, args ...string) (stdout, stderr string) {
	t.Helper()

	var out, errOut bytes.Buffer

	cmd := exec.CommandContext(t.Context(), name, args...)
	cmd.Dir = dir
	cmd.Stdout, cmd.Stderr = &out, &errOut

	err := cmd.Run()

	var exit *exec.ExitError
	if err != nil && (!errors.As(err, &exit) || exit.ExitCode() != found) {
		t.Fatalf("%s %v: %v\n%s%s", name, args, err, out.String(), errOut.String())
	}

	return out.String(), errOut.String()
}

// hadolintVersion is what hadolint --version prints, read once for every test.
var hadolintVersion = sync.OnceValues(func() ([]byte, error) {
	return exec.CommandContext(context.Background(), "hadolint", "--version").Output()
})

// hadolint runs the pinned hadolint over a file in dir with the kit's
// .hadolint.yaml, as the README's quick start does: another release decides
// other rules, so it fails the test first.
func hadolint(t *testing.T, dir, file string) []finding {
	t.Helper()

	version, err := hadolintVersion()
	if err != nil {
		t.Fatalf("hadolint --version: %v", err)
	}

	got := strings.TrimPrefix(strings.TrimSpace(string(version)), "Haskell Dockerfile Linter ")
	if want := strings.TrimPrefix(load(t).Hadolint, "v"); got != want {
		t.Fatalf("hadolint is %s, and the Docker kit pins %s: kits/repo/tools/README.md says how to install it", got, want)
	}

	config, err := filepath.Abs(".hadolint.yaml")
	if err != nil {
		t.Fatal(err)
	}

	// 1: it found something.
	stdout, stderr := run(t, dir, 1, "hadolint", "--config", config, "--no-color", "--format", "json", file)
	if stderr != "" {
		t.Fatalf("hadolint: %s", stderr)
	}

	var found []struct {
		Code    string `json:"code"`
		File    string `json:"file"`
		Line    int    `json:"line"`
		Message string `json:"message"`
	}
	if err := json.Unmarshal([]byte(stdout), &found); err != nil {
		t.Fatalf("read hadolint's findings: %v\n%s", err, stdout)
	}

	out := make([]finding, 0, len(found))
	for _, f := range found {
		out = append(out, finding{f.File, f.Line, f.Code, f.Message})
	}

	return out
}

// buildKitSetting is the value of BUILDKIT_DOCKERFILE_CHECK the README's
// quick start passes to docker buildx build --check.
func buildKitSetting(t *testing.T) string {
	t.Helper()

	data, err := os.ReadFile("README.md")
	if err != nil {
		t.Fatal(err)
	}

	m := regexp.MustCompile(`BUILDKIT_DOCKERFILE_CHECK=(\S+)`).FindSubmatch(data)
	if m == nil {
		t.Fatal("README.md passes no BUILDKIT_DOCKERFILE_CHECK")
	}

	return string(m[1])
}

// platform is the one BuildKit's checks build for in the tests, whatever
// machine runs them, so that every machine reports the same.
var platform = ocispecs.Platform{OS: "linux", Architecture: "amd64"}

// offline answers BuildKit's questions about images with an empty image
// config, as for scratch: the tests ask no registry.
type offline struct{}

func (offline) ResolveImageConfig(_ context.Context, ref string, _ sourceresolver.Opt) (string, digest.Digest, []byte, error) {
	return ref, "", []byte("{}"), nil
}

// buildKit runs BuildKit's Dockerfile checks at the release go.mod pins, the
// code `docker buildx build --check` runs, over a Dockerfile, and keeps what
// the README's setting does not skip. It asks no daemon and no registry: an
// image reads as an empty one. A Dockerfile BuildKit refuses, where
// `docker buildx build --check` fails with an error, is a buildkit-error
// finding.
func buildKit(t *testing.T, file string, data []byte) []finding {
	t.Helper()

	setting, err := linter.ParseLintOptions(buildKitSetting(t))
	if err != nil {
		t.Fatal(err)
	}

	results, err := dockerfile2llb.DockerfileLint(t.Context(), data, dockerfile2llb.ConvertOpt{
		SourceMap:      &llb.SourceMap{Filename: file, Language: "Dockerfile", Data: data, Definition: &llb.Definition{}},
		BuildPlatforms: []ocispecs.Platform{platform},
		TargetPlatform: &platform,
		MetaResolver:   offline{},
	})
	if err != nil {
		t.Fatal(err)
	}

	var out []finding

	for _, w := range results.Warnings {
		if !slices.Contains(setting.SkipRules, w.RuleName) {
			out = append(out, finding{file, int(w.Location.GetRanges()[0].GetStart().GetLine()), w.RuleName, w.Detail})
		}
	}

	if e := results.Error; e != nil {
		line := 1
		if r := e.Location.GetRanges(); len(r) > 0 {
			line = int(r[0].GetStart().GetLine())
		}

		out = append(out, finding{file, line, "buildkit-error", e.Message})
	}

	return out
}

// scriptLine is one line check-docker.ts reports: file:line: rule: message.
var scriptLine = regexp.MustCompile(`^(.+?):([0-9]+): ([a-z-]+): (.+)$`)

// checkDocker runs scripts/check-docker.ts in dir as a project runs its copy,
// and returns the lines it reports and its exit status: 0, 1 with findings,
// or 2 on a usage error.
func checkDocker(t *testing.T, dir, stdin string, args ...string) ([]string, int) {
	t.Helper()

	script, err := filepath.Abs(filepath.Join("scripts", "check-docker.ts"))
	if err != nil {
		t.Fatal(err)
	}

	cmd := exec.CommandContext(t.Context(), "node", append([]string{script}, args...)...)
	cmd.Dir = dir
	// More than a pipe holds, so the script must wait for the rest of it.
	cmd.Stdin = strings.NewReader(strings.Repeat(" ", 1<<20) + stdin)

	var stderr bytes.Buffer

	cmd.Stderr = &stderr

	err = cmd.Run()

	var exit *exec.ExitError
	if err != nil && !errors.As(err, &exit) {
		t.Fatalf("check-docker.ts: %v", err)
	}

	lines := strings.Split(strings.TrimSuffix(stderr.String(), "\n"), "\n")
	if stderr.Len() == 0 {
		lines = nil
	}

	if exit != nil {
		return lines, exit.ExitCode()
	}

	return lines, 0
}

// script runs check-docker.ts over the files and returns its findings,
// failing the test on a line that is not a finding or an exit status that
// disagrees with them.
func script(t *testing.T, dir string, files ...string) []finding {
	t.Helper()

	lines, code := checkDocker(t, dir, "", files...)

	var out []finding

	for _, line := range lines {
		m := scriptLine.FindStringSubmatch(line)
		if m == nil {
			t.Fatalf("check-docker.ts printed a line that is not a finding: %q", line)
		}

		n, _ := strconv.Atoi(m[2])
		out = append(out, finding{m[1], n, m[3], m[4]})
	}

	if code != map[bool]int{true: 1, false: 0}[len(out) > 0] {
		t.Errorf("check-docker.ts exited %d with findings %v", code, out)
	}

	return out
}

// A glob that matches nothing must not pass as a clean run.
func TestNoFiles(t *testing.T) {
	t.Parallel()

	lines, code := checkDocker(t, t.TempDir(), "")
	if code != 2 || len(lines) == 0 || !strings.Contains(lines[0], "no file to check") {
		t.Errorf("check-docker.ts with no files exited %d with %q, want 2 and why", code, lines)
	}
}

// fixture is a file of testdata/fixtures. Its comment lines may say:
//
//	# flags: DL3008,final-user   the rules a flagged fixture breaks, exactly
//	# clean: final-user          the kit checks a clean fixture shows passing
type fixture struct {
	name         string
	data         []byte
	flags, clean []string
}

func fixtures(t *testing.T, kind string) []fixture {
	t.Helper()

	dir := filepath.Join("testdata", "fixtures", kind)

	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}

	var all []fixture

	for _, e := range entries {
		data, err := os.ReadFile(filepath.Join(dir, e.Name()))
		if err != nil {
			t.Fatal(err)
		}

		f := fixture{name: e.Name(), data: data}

		for line := range strings.Lines(string(data)) {
			if flags, ok := strings.CutPrefix(strings.TrimSpace(line), "# flags: "); ok {
				f.flags = strings.Split(flags, ",")
				slices.Sort(f.flags)
			}

			if clean, ok := strings.CutPrefix(strings.TrimSpace(line), "# clean: "); ok {
				f.clean = strings.Split(clean, ",")
			}
		}

		if kind == "flagged" && len(f.flags) == 0 {
			t.Fatalf("%s has no # flags: line", e.Name())
		}

		all = append(all, f)
	}

	return all
}

// check writes the fixture into a new repository, as Dockerfile or
// compose.yaml beside a .dockerignore (none when it flags dockerignore), and
// runs there what a project runs: hadolint, BuildKit's checks and the script
// over a Dockerfile, the script over a Compose file.
func (f fixture) check(t *testing.T) []finding {
	t.Helper()

	dir := t.TempDir()
	name := "Dockerfile"

	if strings.HasSuffix(f.name, ".compose.yaml.in") {
		name = "compose.yaml"
	}

	write(t, dir, map[string]string{name: string(f.data)})

	if !slices.Contains(f.flags, "dockerignore") {
		write(t, dir, map[string]string{".dockerignore": "*\n!app\n"})
	}

	if name == "compose.yaml" {
		return script(t, dir)
	}

	return slices.Concat(hadolint(t, dir, name), buildKit(t, name, f.data), script(t, dir))
}

// write writes files into dir, by their paths under it.
func write(t *testing.T, dir string, files map[string]string) {
	t.Helper()

	for name, content := range files {
		if err := os.MkdirAll(filepath.Join(dir, path.Dir(name)), 0o750); err != nil {
			t.Fatal(err)
		}

		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
}

func rules(found []finding) []string {
	var names []string
	for _, f := range found {
		names = append(names, f.rule)
	}

	slices.Sort(names)

	return slices.Compact(names)
}

// TestFlagged: each flagged fixture breaks exactly the rules its comment
// names, and every rule that is on is broken by one of them or by a
// dockerCases Dockerfile that Docker checks with the README's setting.
func TestFlagged(t *testing.T) {
	t.Parallel()

	k := load(t)
	covered := map[string]bool{}

	for _, f := range fixtures(t, "flagged") {
		for _, r := range f.flags {
			covered[r] = true
		}

		t.Run(f.name, func(t *testing.T) {
			t.Parallel()

			got := f.check(t)
			// rules removes repeats. Check each capability and port in these fixtures.
			counts := map[string]int{"capabilities.compose.yaml.in": 4, "database-ports.compose.yaml.in": 18, "raw-ports.compose.yaml.in": 11}
			if n := counts[f.name]; n > 0 && len(got) != n {
				t.Errorf("got %d findings, want %d", len(got), n)
			}

			if !slices.Equal(rules(got), f.flags) {
				t.Errorf("got %v, want %v\n%v", rules(got), f.flags, got)
			}
		})
	}

	for _, c := range dockerCases {
		if c.setting {
			for _, r := range c.want {
				covered[r] = true
			}
		}
	}

	for _, rules := range [][]Rule{k.Rules, k.Checks, k.Own} {
		for _, r := range Named(rules, stateOn) {
			if !covered[r] {
				t.Errorf("%s is on and no flagged fixture breaks it", r)
			}
		}
	}
}

// TestClean: correct Dockerfiles and Compose files pass, those of the rules
// the kit turns off among them, and every kit check that is on has one.
func TestClean(t *testing.T) {
	t.Parallel()

	k := load(t)
	shown := map[string]bool{}

	for _, f := range fixtures(t, "clean") {
		for _, r := range f.clean {
			if !slices.ContainsFunc(k.Own, func(o Rule) bool { return o.Rule == r }) {
				t.Errorf("%s: # clean: names %s, which checks.yaml does not decide", f.name, r)
			}

			shown[r] = true
		}

		t.Run(f.name, func(t *testing.T) {
			t.Parallel()

			if got := f.check(t); len(got) > 0 {
				t.Errorf("a clean fixture has findings:\n%v", got)
			}
		})
	}

	for _, r := range Named(k.Own, stateOn) {
		if !shown[r] {
			t.Errorf("%s is on and no clean fixture names it in # clean:", r)
		}
	}
}

// TestTemplates: the Dockerfiles a project copies pass every check, run in
// templates/ as a project runs them beside their .dockerignore files.
func TestTemplates(t *testing.T) {
	t.Parallel()

	entries, err := os.ReadDir("templates")
	if err != nil {
		t.Fatal(err)
	}

	var files []string

	for _, e := range entries {
		if !strings.HasSuffix(e.Name(), ".Dockerfile") {
			continue
		}

		files = append(files, e.Name())

		data, err := os.ReadFile(filepath.Join("templates", e.Name()))
		if err != nil {
			t.Fatal(err)
		}

		if found := slices.Concat(hadolint(t, "templates", e.Name()), buildKit(t, e.Name(), data)); len(found) > 0 {
			t.Errorf("%s: %v", e.Name(), found)
		}
	}

	if found := script(t, "templates", files...); len(found) > 0 {
		t.Errorf("check-docker.ts: %v", found)
	}
}

var rustBuild = regexp.MustCompile(`(?s)--mount=type=cache,id=cargo-target-([\w-]+),target=/src/target,sharing=locked .*` +
	`&& rm -f target/release/([\w-]+) .*&& cargo build --release --locked .*&& cp /src/target/release/([\w-]+) `)

// TestRustCache: each project that copies the Dockerfile has a target folder of its own on a shared builder. A cache
// mount with no id takes its path for one, which is the same in every copy. And a package that has another name now
// fails the build: without the rm, cp finds the binary that an earlier build left there.
func TestRustCache(t *testing.T) {
	t.Parallel()

	data, err := os.ReadFile(filepath.Join("templates", "rust.Dockerfile"))
	if err != nil {
		t.Fatal(err)
	}

	names := rustBuild.FindStringSubmatch(string(data))
	if names == nil {
		t.Fatalf("the build has no cache id of its own, or doesn't remove the old binary first:\n%s", data)
	}

	if names[1] != names[2] || names[2] != names[3] {
		t.Errorf("the cache id, the removed binary and the copied one have three names: %v", names[1:])
	}
}
