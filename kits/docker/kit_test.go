package docker

import (
	"os"
	"path/filepath"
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

func TestParseProject(t *testing.T) {
	t.Parallel()

	k := load(t)

	tests := []struct {
		name, data, err string
	}{
		{"no section", "go:\n  role: cli\n", ""},
		{"an empty section", "docker: {}\n", ""},
		{"an exception", "docker:\n  exceptions:\n    - rule: final-user\n      path: ^tools/Dockerfile$\n      why: The tool runs as root to bind port 80 in the test network.\n", ""},
		{"an unknown field", "docker:\n  except: []\n", "field except not found"},
		{"a rule that is off", "docker:\n  exceptions:\n    - rule: DL3008\n      path: ^Dockerfile$\n      why: The packages are pinned elsewhere.\n", "no rule the Docker kit has on"},
		{"no path", "docker:\n  exceptions:\n    - rule: DL3004\n      why: The image builds as a user.\n", "path is missing"},
		{"a path for every file", "docker:\n  exceptions:\n    - rule: DL3004\n      path: .*\n      why: The image builds as a user.\n", "matches every file"},
		{"no reason", "docker:\n  exceptions:\n    - rule: DL3004\n      path: ^Dockerfile$\n", "why must say"},
		{"twice", "docker:\n  exceptions:\n    - rule: DL3004\n      path: ^Dockerfile$\n      why: The image builds as a user.\n    - rule: DL3004\n      path: ^Dockerfile$\n      why: Again.  Twice over.\n", "lifts the same"},
		{"a vulnerability", "docker:\n  exceptions:\n    - rule: DEBIAN-CVE-2026-1\n      path: ^Dockerfile$\n      why: The fixed package is not released yet.\n", ""},
		{"a misspelt rule", "docker:\n  exceptions:\n    - rule: final_user\n      path: ^Dockerfile$\n      why: The tool runs as root.\n", "no rule the Docker kit has on"},
		{"a target", "docker:\n  targets:\n    - dockerfile: Dockerfile\n      stage: debug\n", ""},
		{"a target with no stage", "docker:\n  targets:\n    - dockerfile: Dockerfile\n", "name the dockerfile and the stage"},
		{"a target twice", "docker:\n  targets:\n    - {dockerfile: Dockerfile, stage: debug}\n    - {dockerfile: Dockerfile, stage: debug}\n", "names the same"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			_, err := k.ParseProject([]byte(tt.data), "agentic-kit.yaml")
			if tt.err == "" && err != nil || tt.err != "" && (err == nil || !strings.Contains(err.Error(), tt.err)) {
				t.Errorf("got %v, want %q", err, tt.err)
			}
		})
	}
}

func TestLift(t *testing.T) {
	t.Parallel()

	k := load(t)

	p, err := k.ParseProject([]byte("docker:\n  exceptions:\n"+
		"    - rule: final-user\n      path: ^tools/\n      why: The tools image runs as root to bind port 80.\n"+
		"    - rule: DL3004\n      path: ^old/\n      why: The old image is built by hand.\n"+
		"    - rule: DEBIAN-CVE-2026-1\n      path: ^Dockerfile$\n      why: The fixed package is not in the base image yet.\n"), "agentic-kit.yaml")
	if err != nil {
		t.Fatal(err)
	}

	kept, unused := p.Lift([]Finding{
		{File: "tools/Dockerfile", Rule: "final-user"},
		{File: "Dockerfile", Rule: "final-user"},
		{File: "tools/Dockerfile", Rule: "DL3004"},
	}, false)

	if len(kept) != 2 || kept[0].File != "Dockerfile" || kept[1].Rule != "DL3004" {
		t.Errorf("kept %v, want the finding in Dockerfile and the DL3004 one", kept)
	}

	// kit check does not judge the exception for a vulnerability.
	if len(unused) != 1 || !strings.Contains(unused[0].Error(), "exception 2 lifts nothing") {
		t.Errorf("unused: %v, want exception 2", unused)
	}

	kept, unused = p.Lift([]Finding{{File: "Dockerfile", Rule: "DEBIAN-CVE-2026-1"}, {File: "Dockerfile", Rule: "GHSA-aaaa-bbbb-cccc"}}, true)
	if len(kept) != 1 || kept[0].Rule != "GHSA-aaaa-bbbb-cccc" || len(unused) != 0 {
		t.Errorf("kit audit kept %v and found unused %v, want the GHSA finding and no unused exception", kept, unused)
	}
}

func TestDeployedStages(t *testing.T) {
	t.Parallel()

	k := load(t)

	const base = "registry.example.com/base:1.0@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

	data := []byte("FROM " + base + " AS debug\nRUN echo debug\n\nFROM debug AS slim\nUSER 0\n\n" +
		"FROM registry.example.com/run:2.0@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef\nUSER 65532:65532\n")

	tests := []struct {
		deployed []string
		want     []string
	}{
		{nil, nil},
		{[]string{"debug"}, []string{"1:stage debug sets no USER"}},
		{[]string{"DEBUG", "slim"}, []string{"1:stage debug sets no USER", "5:stage slim runs as USER 0"}},
		{[]string{"missing"}, []string{"1:no stage named missing to deploy"}},
	}

	for _, tt := range tests {
		var got []string

		for _, f := range k.Dockerfile(t.Context(), "Dockerfile", data, tt.deployed) {
			what, _, _ := strings.Cut(f.Message, ": ")
			got = append(got, strconv.Itoa(f.Line)+":"+what)
		}

		if !slices.Equal(got, tt.want) {
			t.Errorf("deployed %v: got %q, want %q", tt.deployed, got, tt.want)
		}
	}

	images := k.Images("Dockerfile", data, []string{"slim"})
	if len(images) != 2 || images[0].Ref != "registry.example.com/run:2.0@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef" ||
		images[1].Ref != base || images[1].Line != 1 {
		t.Errorf("images: %v, want the last stage's base and the one slim builds on", images)
	}
}

func TestVulnerabilities(t *testing.T) {
	t.Parallel()

	// The shape osv-scanner v2.7.1 prints with --format=json, cut to the fields read.
	printed := `{"results": [{"packages": [{"package": {"name": "openssl", "version": "3.5.1-1", "ecosystem": "Debian:13"},
	  "vulnerabilities": [
	    {"id": "DEBIAN-CVE-2026-1", "affected": [{"package": {"name": "openssl", "ecosystem": "Debian:13"}, "ranges": [{"events": [{"introduced": "0"}, {"fixed": "3.5.1-2"}]}]}]},
	    {"id": "DEBIAN-CVE-2026-2", "affected": [{"package": {"name": "openssl", "ecosystem": "Debian:13"}, "ranges": [{"events": [{"introduced": "0"}]}]},
	                                            {"package": {"name": "openssl", "ecosystem": "Debian:14"}, "ranges": [{"events": [{"introduced": "0"}, {"fixed": "3.6.0-1"}]}]}]}
	  ]}]}]}`

	got, err := Vulnerabilities(Image{File: "Dockerfile", Line: 3, Ref: "debian:13"}, []byte(printed))
	if err != nil {
		t.Fatal(err)
	}

	if len(got) != 1 || got[0].Rule != "DEBIAN-CVE-2026-1" || got[0].Line != 3 || !strings.Contains(got[0].Message, "fixed in 3.5.1-2") {
		t.Errorf("got %v, want DEBIAN-CVE-2026-1 alone: the other has no fix in Debian 13", got)
	}

	if _, err := Vulnerabilities(Image{Ref: "debian:13"}, []byte("not json")); err == nil {
		t.Error("output that is not JSON passed")
	}
}

func TestComposeIncludesAndBuilds(t *testing.T) {
	t.Parallel()

	k := load(t)
	dir := t.TempDir()

	files := map[string]string{
		"compose.yaml": "include:\n  - deploy/db.yml\n  - path: [deploy/cache.yml]\n  - path: deploy/missing.yml\n  - oci://registry.example.com/stack:1\n" +
			"services:\n  app:\n    build:\n      context: .\n      dockerfile: app.df\n      target: run\n",
		"deploy/db.yml":    "services: {}\n",
		"deploy/cache.yml": "services: {}\n",
		".dockerignore":    "*\n",
	}

	for name, content := range files {
		if err := os.MkdirAll(filepath.Join(dir, filepath.Dir(name)), 0o750); err != nil {
			t.Fatal(err)
		}

		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	has := func(name string) bool { _, ok := files[name]; return ok }

	got := k.Compose(t.Context(), dir, "compose.yaml", []byte(files["compose.yaml"]), has)

	if !slices.Equal(got.Includes, []string{"deploy/db.yml", "deploy/cache.yml"}) {
		t.Errorf("includes: %v", got.Includes)
	}

	if len(got.Findings) != 1 || !strings.Contains(got.Findings[0].Message, "deploy/missing.yml") || got.Findings[0].Line != 4 {
		t.Errorf("findings: %v, want the missing include on line 4", got.Findings)
	}

	if !slices.Equal(got.Builds, []Target{{Dockerfile: "app.df", Stage: "run"}}) {
		t.Errorf("builds: %v", got.Builds)
	}
}

func TestDockerignore(t *testing.T) {
	t.Parallel()

	k := load(t)

	tests := []struct {
		file  string
		has   []string
		flags bool
	}{
		{"Dockerfile", nil, true},
		{"Dockerfile", []string{".dockerignore"}, false},
		{"deploy/api/Dockerfile", []string{".dockerignore"}, false},
		{"deploy/api/Dockerfile", []string{"deploy/api/Dockerfile.dockerignore"}, false},
		{"deploy/api/Dockerfile", []string{"deploy/web/.dockerignore", "deploy/api/other.dockerignore"}, true},
	}

	for _, tt := range tests {
		got := k.Dockerignore(tt.file, func(name string) bool { return slices.Contains(tt.has, name) })
		if (len(got) > 0) != tt.flags {
			t.Errorf("%s with %v: %v, want flagged %v", tt.file, tt.has, got, tt.flags)
		}
	}
}

func TestPinned(t *testing.T) {
	t.Parallel()

	const sum = "@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"

	for ref, want := range map[string]bool{
		"golang:1.27.5" + sum:             true,
		"ghcr.io/org/app:v1" + sum:        true,
		"localhost:5000/app:1" + sum:      true,
		"golang:1.27.5":                   false,
		"golang" + sum:                    false,
		"golang:latest" + sum:             false,
		"golang:1.27.5@sha256:0123":       false,
		"not a reference":                 false,
		"localhost:5000/app" + sum:        false,
		"registry.example.com:443/app:v2": false,
	} {
		if got := Pinned(ref); got != want {
			t.Errorf("Pinned(%q) = %v, want %v", ref, got, want)
		}
	}
}

func TestNonRoot(t *testing.T) {
	t.Parallel()

	for user, want := range map[string]bool{
		"65532:65532": true, "1001:0": true, "1001": true, "1001:app": true,
		"0": false, "0:1000": false, "000": false, "root": false, "app": false, "": false, "-1": false, ":1000": false,
	} {
		if got := nonRoot(user); got != want {
			t.Errorf("nonRoot(%q) = %v, want %v", user, got, want)
		}
	}
}
