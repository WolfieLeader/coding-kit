package kit

import (
	"bytes"
	"encoding/json/v2"
	"errors"
	"io/fs"
	"maps"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"testing"
)

const repoRoot = "../.."

func load(t *testing.T) *Kit {
	t.Helper()

	k, err := Load(os.DirFS(repoRoot))
	if err != nil {
		t.Fatalf("load the kit: %v", err)
	}

	return k
}

// golangciLint runs the installed golangci-lint in dir and returns its
// standard output. A run that reports findings exits with 1, which is not a
// failure here.
func golangciLint(t *testing.T, dir string, args ...string) []byte {
	t.Helper()

	cmd := exec.CommandContext(t.Context(), "golangci-lint", args...)
	cmd.Dir = dir

	var stderr bytes.Buffer
	cmd.Stderr = &stderr

	out, err := cmd.Output()

	var exit *exec.ExitError
	if err != nil && (!errors.As(err, &exit) || exit.ExitCode() != 1) {
		t.Fatalf("golangci-lint %s: %v\n%s", strings.Join(args, " "), err, stderr.String())
	}

	return out
}

// TestToolsArePinned fails when the installed Go or golangci-lint is not the
// release the kit targets.
func TestToolsArePinned(t *testing.T) {
	k := load(t)

	if got := runtime.Version(); !strings.HasPrefix(got, "go"+k.Go+".") && got != "go"+k.Go {
		t.Errorf("Go is %s, the kit targets %s", got, k.Go)
	}

	version := string(golangciLint(t, ".", "version", "--short"))
	if got := "v" + strings.TrimSpace(version); got != k.Version {
		t.Errorf("golangci-lint is %s, the kit pins %s", got, k.Version)
	}
}

// TestEveryLinterIsDecided fails when the installed golangci-lint has a
// linter the kit has not decided, or the kit decides one that is gone.
func TestEveryLinterIsDecided(t *testing.T) {
	k := load(t)

	var listed map[string][]struct {
		Name string `json:"name"`
	}

	if err := json.Unmarshal(golangciLint(t, ".", "linters", "--json"), &listed); err != nil {
		t.Fatalf("parse the linter list: %v", err)
	}

	var have []string

	for _, group := range listed {
		for _, linter := range group {
			have = append(have, linter.Name)
		}
	}

	slices.Sort(have)

	decided := make([]string, 0, len(k.Decisions))
	for i := range k.Decisions {
		decided = append(decided, k.Decisions[i].Name)
	}

	for _, name := range have {
		if !slices.Contains(decided, name) {
			t.Errorf("%s is in golangci-lint %s and not in decisions.yaml: decide it", name, k.Version)
		}
	}

	for _, name := range decided {
		if !slices.Contains(have, name) {
			t.Errorf("%s is in decisions.yaml and not in golangci-lint %s: remove it", name, k.Version)
		}
	}
}

// TestRepositoryFollowsItsProfile fails when the repository's own configuration, a copy of the cli profile with
// its own exclusions, holds an older pattern than the profile.
func TestRepositoryFollowsItsProfile(t *testing.T) {
	t.Parallel()

	profile, err := os.ReadFile("profiles/cli.golangci.yml")
	if err != nil {
		t.Fatal(err)
	}

	own, err := os.ReadFile(filepath.Join(repoRoot, ConfigFile))
	if err != nil {
		t.Fatal(err)
	}

	for line := range strings.Lines(string(profile)) {
		if strings.Contains(line, " source: ") && !strings.Contains(string(own), line) {
			t.Errorf("not in %s: %s", ConfigFile, strings.TrimSpace(line))
		}
	}
}

// TestGeneratedFilesAreCurrent fails when a generated file differs from what
// the decisions and picks render to, or when a stand-in package is left over
// from a pick that is gone.
func TestGeneratedFilesAreCurrent(t *testing.T) {
	files, err := load(t).Files(os.DirFS(repoRoot))
	if err != nil {
		t.Fatalf("render: %v", err)
	}

	for _, name := range slices.Sorted(maps.Keys(files)) {
		onDisk, readErr := os.ReadFile(name)
		if readErr != nil {
			t.Errorf("%s: %v", name, readErr)

			continue
		}

		if !bytes.Equal(onDisk, files[name]) {
			t.Errorf("%s is stale: run `go run ./cmd/render` in kits/go", name)
		}
	}

	vendor := filepath.Join(Fixtures, "vendor")

	err = filepath.WalkDir(vendor, func(name string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil || entry.IsDir() || filepath.Ext(name) != ".go" {
			return walkErr
		}

		// Every stand-in package has a generated file. A hand-written file
		// next to it gives the package the few names a fixture calls.
		if _, ok := files[filepath.ToSlash(filepath.Join(filepath.Dir(name), standInFile))]; !ok {
			t.Errorf("%s is in no pick: remove its folder", name)
		}

		return nil
	})
	if err != nil {
		t.Fatalf("walk %s: %v", vendor, err)
	}
}

// TestProfilesAreValid checks every profile, and the kit's own configuration,
// against golangci-lint's schema.
func TestProfilesAreValid(t *testing.T) {
	for _, role := range Roles() {
		golangciLint(t, ".", "config", "verify", "--config", ProfilePath(role))
	}

	golangciLint(t, ".", "config", "verify", "--config", filepath.Join(repoRoot, ConfigFile))
}

type finding struct {
	file   string
	linter string
	line   int
}

// reported is a finding with the linter's message.
type reported struct {
	text string
	finding
}

type report struct {
	Issues []struct {
		FromLinter string `json:"FromLinter"`
		Text       string `json:"Text"`
		Pos        struct {
			Filename string `json:"Filename"`
			Line     int    `json:"Line"`
		} `json:"Pos"`
	} `json:"Issues"`
}

// lint runs a configuration over packages of dir and returns the findings,
// with file names relative to dir.
func lint(t *testing.T, config, dir string, packages ...string) []reported {
	t.Helper()

	config, err := filepath.Abs(config)
	if err != nil {
		t.Fatalf("resolve the configuration: %v", err)
	}

	root, err := filepath.Abs(dir)
	if err != nil {
		t.Fatalf("resolve %s: %v", dir, err)
	}

	args := append([]string{"run", "--allow-parallel-runners", "--config", config, "--path-mode", "abs", "--output.json.path", "stdout", "--output.text.path", "stderr"}, packages...)
	out, _, _ := bytes.Cut(golangciLint(t, dir, args...), []byte("\n"))

	var parsed report
	if err := json.Unmarshal(out, &parsed); err != nil {
		t.Fatalf("parse the report of %s: %v", config, err)
	}

	var findings []reported

	for i := range parsed.Issues {
		issue := &parsed.Issues[i]

		file, err := filepath.Rel(root, issue.Pos.Filename)
		if err != nil {
			t.Fatalf("finding outside %s: %v", dir, err)
		}

		findings = append(findings, reported{
			text:   issue.Text,
			file:   filepath.ToSlash(file),
			linter: issue.FromLinter,
			line:   issue.Pos.Line,
		})
	}

	return findings
}

var (
	wantHere  = regexp.MustCompile(`// want ([a-z0-9_,]+)$`)
	wantBelow = regexp.MustCompile(`^\s*// want-below ([a-z0-9_,]+)$`)
)

// wants reads the expected findings from the comments of the Go files under
// the given folders of dir. `// want a,b` at the end of a line expects
// linters a and b on that line; `// want-below a` on its own line expects a
// on the next line.
func wants(t *testing.T, dir string, folders ...string) []finding {
	t.Helper()

	var expected []finding

	for _, folder := range folders {
		err := filepath.WalkDir(filepath.Join(dir, folder), func(name string, entry fs.DirEntry, err error) error {
			if err != nil || entry.IsDir() || filepath.Ext(name) != ".go" {
				return err
			}

			data, err := os.ReadFile(name)
			if err != nil {
				return err
			}

			file, err := filepath.Rel(dir, name)
			if err != nil {
				return err
			}

			for i, text := range strings.Split(string(data), "\n") {
				line := i + 1
				match := wantHere.FindStringSubmatch(text)

				if below := wantBelow.FindStringSubmatch(text); below != nil {
					match, line = below, line+1
				}

				if match == nil {
					continue
				}

				for linter := range strings.SplitSeq(match[1], ",") {
					expected = append(expected, finding{file: filepath.ToSlash(file), linter: linter, line: line})
				}
			}

			return nil
		})
		if err != nil {
			t.Fatalf("read the fixtures in %s: %v", folder, err)
		}
	}

	return expected
}

func (f finding) String() string { return f.file + ":" + strconv.Itoa(f.line) + " " + f.linter }

// noFixture lists the linters that are on and that no fixture triggers, each
// with the reason. Every other linter that is on must report in the fixtures,
// which proves it runs and is configured.
var noFixture = map[string]string{
	"bidichk":         "a fixture would put a bidirectional control character in this repository",
	"clickhouselint":  "needs the types of the ClickHouse driver",
	"gomoddirectives": "reports on go.mod; TestGoModIsChecked covers it",
	"promlinter":      "needs the types of the Prometheus client",
	"protogetter":     "needs generated protobuf code",
	"spancheck":       "needs the types of the OpenTelemetry tracer",
}

// The tests that run golangci-lint are not parallel: it holds a lock, and a
// second run at the same time fails.

// TestFixtures runs every profile over the fixtures. The findings must be
// exactly the ones the fixtures ask for: nothing missing, nothing extra, and
// none at all in the clean package. Every pick and every linter of a profile
// must be triggered.
func TestFixtures(t *testing.T) {
	k := load(t)

	for _, role := range Roles() {
		t.Run(role, func(t *testing.T) {
			got := lint(t, ProfilePath(role), Fixtures, "./flagged/...", "./clean/...", "./"+role+"/...")
			want := wants(t, Fixtures, "flagged", "clean", role)

			for _, f := range want {
				if !slices.ContainsFunc(got, func(r reported) bool { return r.finding == f }) {
					t.Errorf("not reported: %s", f)
				}
			}

			for _, r := range got {
				if !slices.Contains(want, r.finding) {
					t.Errorf("reported and not expected: %s: %s", r.finding, r.text)
				}
			}

			for _, pick := range k.PicksFor(role) {
				hit := slices.ContainsFunc(got, func(r reported) bool { return strings.Contains(r.text, pick.Message()) })
				if !hit {
					t.Errorf("pick %s has no fixture that breaks it", pick.ID)
				}
			}

			for _, d := range k.Enabled(role) {
				hit := slices.ContainsFunc(got, func(r reported) bool { return r.linter == d.Name })
				_, excused := noFixture[d.Name]

				switch {
				case !hit && !excused:
					t.Errorf("%s is on and no fixture triggers it", d.Name)
				case hit && excused:
					t.Errorf("%s has a fixture now: remove it from noFixture", d.Name)
				}
			}
		})
	}
}

// TestGoModIsChecked fails when a profile accepts a go.mod that names an
// older Go release than the kit targets, or one with a directive that changes
// what is built or linted behind the kit's back.
func TestGoModIsChecked(t *testing.T) {
	const current = "module example.com/app\n\ngo 1.27.0\n"

	for name, mod := range map[string]string{
		"an older release": "module example.com/app\n\ngo 1.26.0\n",
		"exclude":          current + "\nexclude example.com/other v1.0.0\n",
		"godebug":          current + "\ngodebug http2client=0\n",
		"ignore":           current + "\nignore ./legacy\n",
		"local replace":    current + "\nreplace example.com/other => ./other\n",
		"nextjs.org/gox":   current + "\nreplace nextjs.org/gox => ./node_modules/next/go\n",
	} {
		t.Run(name, func(t *testing.T) {
			dir := t.TempDir()

			for file, content := range map[string]string{
				"go.mod": mod,
				"app.go": "// Package app is a module with one file.\npackage app\n",
			} {
				if err := os.WriteFile(filepath.Join(dir, file), []byte(content), 0o600); err != nil {
					t.Fatalf("write %s: %v", file, err)
				}
			}

			got := lint(t, ProfilePath("service"), dir, "./...")
			if len(got) != 1 || got[0].linter != "gomoddirectives" || got[0].file != "go.mod" {
				t.Errorf("want one gomoddirectives finding on go.mod, got %v", got)
			}
		})
	}
}

// TestNextGoRoutes lints a Next.js app's Go Route Handlers and Go Proxy,
// written as the Next.js 16.5 docs write them, with the service profile. What
// Next requires (the nextjs.org/go replacement next build writes into go.mod,
// package route in every route folder, upper-case method functions, a
// package-level Config) must report nothing, and the kit's real checks must
// still report. A folder whose name is not a valid import path, such as
// [slug] or (group), cannot be loaded as a package, so it is linted by its
// files.
func TestNextGoRoutes(t *testing.T) {
	const dir = "testdata/nextjs"

	got := lint(t, ProfilePath("service"), dir, ".", "./app/api/...")
	got = append(got, lint(t, ProfilePath("service"), dir, "app/items/[slug]/route.go")...)
	want := wants(t, dir, "app", "proxy.go")

	for _, f := range want {
		if !slices.ContainsFunc(got, func(r reported) bool { return r.finding == f }) {
			t.Errorf("not reported: %s", f)
		}
	}

	for _, r := range got {
		if !slices.Contains(want, r.finding) {
			t.Errorf("reported and not expected: %s: %s", r.finding, r.text)
		}
	}
}

// TestChoices lints the fixtures of every choice with a profile that takes
// it: what the choice bans is reported, and what it keeps passes, including
// the package its default bans.
func TestChoices(t *testing.T) {
	k := load(t)

	for _, c := range k.Choices() {
		t.Run(c.ID, func(t *testing.T) {
			data, err := k.Profile("service", c.ID)
			if err != nil {
				t.Fatalf("render profile with %s: %v", c.ID, err)
			}

			config := filepath.Join(t.TempDir(), ConfigFile)
			if err := os.WriteFile(config, data, 0o600); err != nil {
				t.Fatalf("write config: %v", err)
			}

			folder := strings.TrimPrefix(ChoiceFixture(c.ID), Fixtures+"/")
			got := lint(t, config, Fixtures, "./"+folder+"/...")
			want := wants(t, Fixtures, folder)

			for _, f := range want {
				if !slices.ContainsFunc(got, func(r reported) bool { return r.finding == f }) {
					t.Errorf("not reported: %s", f)
				}
			}

			for _, r := range got {
				if !slices.Contains(want, r.finding) {
					t.Errorf("reported and not expected: %s: %s", r.finding, r.text)
				}

				if !strings.Contains(r.text, c.Message()) {
					t.Errorf("%s: the message does not name the choice: %s", r.finding, r.text)
				}
			}

			if len(want) == 0 {
				t.Errorf("the fixtures of %s expect no finding", c.ID)
			}
		})
	}
}

// TestKitPassesItsOwnConfig lints each Go module of the repository with its
// configuration and runs the analyzers on it.
func TestKitPassesItsOwnConfig(t *testing.T) {
	configs := map[string]string{
		".":                 ConfigFile,
		"kits/go/validate":  "kits/go/" + ProfilePath("library"),
		"kits/go/analyzers": ConfigFile,
	}

	vet := filepath.Join(t.TempDir(), "coding-kit")
	build := exec.CommandContext(t.Context(), "go", "build", "-o", vet, "./cmd/coding-kit")
	build.Dir = filepath.Join(repoRoot, "kits", "go", "analyzers")
	if out, err := build.CombinedOutput(); err != nil {
		t.Fatalf("build coding-kit: %v\n%s", err, out)
	}

	for _, module := range goModules(t) {
		config, ok := configs[module]
		if !ok {
			t.Errorf("%s/go.mod: give the module a golangci-lint configuration here", module)

			continue
		}

		dir := filepath.Join(repoRoot, module)
		for _, r := range lint(t, filepath.Join(repoRoot, config), dir, "./...") {
			t.Errorf("%s: %s:%d: %s", module, r.file, r.line, r.text)
		}

		cmd := exec.CommandContext(t.Context(), vet, "./...")
		cmd.Dir = dir
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Errorf("coding-kit in %s: %v\n%s", module, err, out)
		}
	}
}

// goModules lists the directories of the repository's Go modules, relative to
// its root, leaving out test fixtures.
func goModules(t *testing.T) []string {
	t.Helper()

	var modules []string

	err := filepath.WalkDir(repoRoot, func(path string, d fs.DirEntry, err error) error {
		switch {
		case err != nil:
			return err
		case d.IsDir() && (d.Name() == "testdata" || d.Name() == "node_modules" || strings.HasPrefix(d.Name(), ".") && path != repoRoot):
			return filepath.SkipDir
		case d.Name() == "go.mod":
			rel, err := filepath.Rel(repoRoot, filepath.Dir(path))
			modules = append(modules, filepath.ToSlash(rel))

			return err
		default:
			return nil
		}
	})
	if err != nil {
		t.Fatalf("find the Go modules: %v", err)
	}

	return modules
}
