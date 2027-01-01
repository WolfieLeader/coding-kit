package rust

import (
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

// needTool skips a test on a computer without the tool, and fails it in CI.
func needTool(t *testing.T, name string) {
	t.Helper()

	if _, err := exec.LookPath(name); err == nil {
		return
	}

	if os.Getenv("CI") != "" {
		t.Fatalf("%s is required in CI", name)
	}

	t.Skipf("%s not installed", name)
}

func readFile(t *testing.T, path string) string {
	t.Helper()

	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}

	return string(data)
}

func writeFile(t *testing.T, path, content string) {
	t.Helper()

	if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
		t.Fatal(err)
	}

	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

// runIn runs a command in dir and returns everything it printed.
func runIn(t *testing.T, dir, name string, args ...string) (string, error) {
	t.Helper()

	cmd := exec.CommandContext(t.Context(), name, args...)
	cmd.Dir = dir

	out, err := cmd.CombinedOutput()

	return string(out), err
}

func TestStarterIsFormatted(t *testing.T) {
	t.Parallel()
	needTool(t, "rustfmt")

	config := filepath.Join("profiles", "service", "rustfmt.toml")

	out, err := runIn(t, ".", "rustfmt", "--check", "--config-path", config, "templates/service/src/main.rs")
	if err != nil {
		t.Errorf("rustfmt --check: %v\n%s", err, out)
	}
}

// TestStarterBuildsInItsImage holds the starter's rust-version to a release that
// the Dockerfile template builds with: cargo refuses to build with an older one.
func TestStarterBuildsInItsImage(t *testing.T) {
	t.Parallel()

	image := regexp.MustCompile(`(?m)^FROM rust:(\d+\.\d+)`).
		FindStringSubmatch(readFile(t, filepath.Join("..", "docker", "templates", "rust.Dockerfile")))
	starter := regexp.MustCompile(`(?m)^rust-version = "(\d+\.\d+)`).
		FindStringSubmatch(readFile(t, filepath.Join("templates", "service", "Cargo.toml")))

	if image == nil || starter == nil || image[1] != starter[1] {
		t.Errorf("rust.Dockerfile builds with Rust %v, and the starter asks for %v", image, starter)
	}
}

// TestMakefileDoctest runs `make doctest` on a package with only a binary, where
// `cargo test --doc` fails, and on a library with a doctest that has to run.
func TestMakefileDoctest(t *testing.T) {
	t.Parallel()
	needTool(t, "cargo")
	needTool(t, "make")

	makefile, err := filepath.Abs(filepath.Join("templates", "Makefile"))
	if err != nil {
		t.Fatal(err)
	}

	for _, tc := range []struct{ name, file, code, want string }{
		{"binary", "main.rs", "fn main() {}\n", ""},
		{"library", "lib.rs", "//! ```\n//! assert_eq!(1 + 1, 2);\n//! ```\n", "1 passed"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			dir := t.TempDir()
			writeFile(t, filepath.Join(dir, "Cargo.toml"), "[package]\nname = \"probe\"\nversion = \"0.1.0\"\nedition = \"2024\"\n")
			writeFile(t, filepath.Join(dir, "src", tc.file), tc.code)

			if out, err := runIn(t, dir, "cargo", "generate-lockfile", "--offline"); err != nil {
				t.Fatalf("cargo generate-lockfile: %v\n%s", err, out)
			}

			out, err := runIn(t, dir, "make", "-f", makefile, "doctest")
			if err != nil || !strings.Contains(out, tc.want) {
				t.Errorf("make doctest: %v, want %q in\n%s", err, tc.want, out)
			}
		})
	}

	broken := t.TempDir()
	writeFile(t, filepath.Join(broken, "Cargo.toml"), "[package\n")

	if out, err := runIn(t, broken, "make", "-f", makefile, "doctest"); err == nil {
		t.Errorf("make doctest passed on a Cargo.toml that doesn't parse:\n%s", out)
	}
}

// analyzerBinDir returns a folder with `cargo-coding-kit` in it: the real binary built from
// `analyzers` when online or when Cargo already has its crates, or a tiny stand-in when an
// offline runner has an empty Cargo cache (proving `make coding-kit` runs `cargo coding-kit .`
// and forwards its exit code). It builds in the crate's own target folder, so Cargo compiles the
// crates once and not for each test.
func analyzerBinDir(t *testing.T) string {
	t.Helper()

	target, err := filepath.Abs(filepath.Join("analyzers", "target"))
	if err != nil {
		t.Fatal(err)
	}

	args := []string{"build", "--quiet", "--locked", "--target-dir", target}
	if os.Getenv("KIT_ONLINE") == "" {
		args = append(args, "--offline")
	}

	out, err := runIn(t, "analyzers", "cargo", args...)
	if err == nil {
		return filepath.Join(target, "debug")
	}

	if os.Getenv("KIT_ONLINE") != "" || !strings.Contains(out, "--offline") {
		t.Fatalf("build the analyzers: %v\n%s", err, out)
	}

	stubDir := t.TempDir()
	stub := filepath.Join(stubDir, "cargo-coding-kit")
	script := "#!/bin/sh\nset -eu\n" +
		"if [ \"${1:-}\" != \"coding-kit\" ] || [ \"${2:-}\" != \".\" ]; then\n" +
		"  echo \"unexpected args: $*\" >&2\n" +
		"  exit 2\n" +
		"fi\n" +
		"if grep -q 'fastrand::' src/main.rs; then\n" +
		"  echo 'src/main.rs:2:17: guessable-token: planted' >&2\n" +
		"  exit 1\n" +
		"fi\n"
	writeFile(t, stub, script)

	if err := os.Chmod(stub, 0o700); err != nil {
		t.Fatal(err)
	}

	return stubDir
}

// TestMakefileCodingKit runs `make coding-kit` with the analyzers on PATH, on code that they
// report and on code that they don't, and without them, where it has to say that nothing ran.
func TestMakefileCodingKit(t *testing.T) {
	t.Parallel()
	needTool(t, "cargo")
	needTool(t, "make")

	makefile, err := filepath.Abs(filepath.Join("templates", "Makefile"))
	if err != nil {
		t.Fatal(err)
	}

	binDir := analyzerBinDir(t)

	cargo, err := exec.LookPath("cargo")
	if err != nil {
		t.Fatal(err)
	}

	system := filepath.Dir(cargo) + ":/usr/bin:/bin"

	// Cargo looks in the home folder for a `cargo-coding-kit` before it looks in PATH, so each case has an empty one.
	// rustup looks there for its toolchains, and would download a whole one when it finds none.
	rustup := os.Getenv("RUSTUP_HOME")
	if rustup == "" {
		rustup = filepath.Join(os.Getenv("HOME"), ".rustup")
	}

	for _, tc := range []struct {
		name, path, code, want string
		ci, fails              bool
	}{
		{"clean", binDir + ":" + system, "fn main() {}\n", "", false, false},
		{"planted", binDir + ":" + system, "fn main() {\n    let token = fastrand::u64(..);\n}\n", "guessable-token", false, true},
		{"not installed locally", system, "fn main() {}\n", "did NOT run", false, false},
		{"not installed in CI", system, "fn main() {}\n", "did NOT run", true, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			dir := t.TempDir()
			writeFile(t, filepath.Join(dir, "src", "main.rs"), tc.code)

			cmd := exec.CommandContext(t.Context(), "make", "-f", makefile, "coding-kit")
			cmd.Dir = dir

			env := []string{"PATH=" + tc.path, "HOME=" + dir, "RUSTUP_HOME=" + rustup, "RUSTUP_AUTO_INSTALL=0"}
			if tc.ci {
				env = append(env, "CI=1")
			}

			cmd.Env = env

			out, err := cmd.CombinedOutput()
			if (err != nil) != tc.fails || !strings.Contains(string(out), tc.want) {
				t.Errorf("make coding-kit: %v, want %q in\n%s", err, tc.want, out)
			}
		})
	}
}

// TestMakefileOpengrep verifies make opengrep warns locally when the rules file or binary is
// missing, fails in CI instead of passing silently, and catches planted bugs when both exist.
func TestMakefileOpengrep(t *testing.T) {
	t.Parallel()
	needTool(t, "make")
	needTool(t, "opengrep")

	makefile, err := filepath.Abs(filepath.Join("templates", "Makefile"))
	if err != nil {
		t.Fatal(err)
	}

	rules := readFile(t, filepath.Join("opengrep", "request-input.yaml"))

	for _, tc := range []struct {
		name, path, rules, code, want string
		ci, fails                     bool
	}{
		{
			name: "missing rules file warns locally",
			path: os.Getenv("PATH"),
			code: "fn main() {}\n",
			want: "did NOT run",
		},
		{
			name:  "missing rules file fails in CI",
			path:  os.Getenv("PATH"),
			code:  "fn main() {}\n",
			want:  "not found",
			ci:    true,
			fails: true,
		},
		{
			name:  "missing binary warns locally",
			path:  "/usr/bin:/bin",
			rules: rules,
			code:  "fn main() {}\n",
			want:  "did NOT run",
		},
		{
			name:  "missing binary fails in CI",
			path:  "/usr/bin:/bin",
			rules: rules,
			code:  "fn main() {}\n",
			want:  "not installed",
			ci:    true,
			fails: true,
		},
		{
			name:  "clean code passes",
			path:  os.Getenv("PATH"),
			rules: rules,
			code:  "fn main() {}\n",
		},
		{
			name:  "planted bug fails",
			path:  os.Getenv("PATH"),
			rules: rules,
			code:  "fn f(b: reqwest::ClientBuilder) { let _ = b.danger_accept_invalid_certs(true); }\n",
			want:  "rust-tls-verify-off",
			fails: true,
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			dir := t.TempDir()
			writeFile(t, filepath.Join(dir, "src", "main.rs"), tc.code)
			if tc.rules != "" {
				writeFile(t, filepath.Join(dir, "opengrep", "request-input.yaml"), tc.rules)
			}

			cmd := exec.CommandContext(t.Context(), "make", "-s", "-f", makefile, "opengrep")
			cmd.Dir = dir

			env := []string{"PATH=" + tc.path, "HOME=" + dir}
			if tc.ci {
				env = append(env, "CI=1")
			}

			cmd.Env = env

			out, err := cmd.CombinedOutput()
			if (err != nil) != tc.fails || !strings.Contains(string(out), tc.want) {
				t.Errorf("make opengrep: err=%v (want fails=%t), want %q in\n%s", err, tc.fails, tc.want, out)
			}
		})
	}
}

// TestMakefileZizmor verifies make zizmor runs at auditor persona with --no-ignores
// and filters through scripts/check-workflows.ts when present, catching inline-suppressed vulnerabilities.
func TestMakefileZizmor(t *testing.T) {
	t.Parallel()
	needTool(t, "make")
	needTool(t, "zizmor")

	makefile, err := filepath.Abs(filepath.Join("templates", "Makefile"))
	if err != nil {
		t.Fatal(err)
	}

	actions := filepath.Join("..", "github-actions")
	checkWorkflows := readFile(t, filepath.Join(actions, "scripts", "check-workflows.ts"))
	cleanPedantic := readFile(t, filepath.Join(actions, "testdata", "fixtures", "clean", "superfluous-actions.pedantic.yml"))
	lowConcurrency := readFile(t, filepath.Join(actions, "testdata", "fixtures", "flagged", "concurrency-limits.yml"))
	inlineIgnored := strings.Join([]string{
		"name: Check",
		"on:",
		"  pull_request:",
		"permissions: {}",
		"jobs:",
		"  check:",
		"    runs-on: ubuntu-24.04",
		"    permissions:",
		"      contents: read",
		"    steps:",
		"      - uses: actions/checkout@v4 # zizmor: ignore[unpinned-uses]",
		"        with:",
		"          persist-credentials: false",
		`      - run: echo "${{ github.event.pull_request.title }}" # zizmor: ignore[template-injection]`,
		"",
	}, "\n")

	for _, tc := range []struct {
		name, workflow string
		config         map[string]string
		script, fails  bool
		want           []string
	}{
		{name: "clean pedantic without script", workflow: cleanPedantic},
		{name: "clean pedantic with script", workflow: cleanPedantic, script: true},
		{
			name:     "inline ignored injection and unpinned action fail without script",
			workflow: inlineIgnored,
			want:     []string{"template-injection", "unpinned-uses"},
			fails:    true,
		},
		{
			name:     "inline ignored injection and unpinned action fail with script",
			workflow: inlineIgnored,
			script:   true,
			want:     []string{"template-injection:", "unpinned-uses:"},
			fails:    true,
		},
		{
			name:     "kit pedantic audit fails with script",
			workflow: lowConcurrency,
			script:   true,
			want:     []string{"concurrency-limits:"},
			fails:    true,
		},
		{
			name:     "root zizmor.yml is passed via --config",
			workflow: cleanPedantic,
			config:   map[string]string{"zizmor.yml": "rules: ["},
			script:   true,
			want:     []string{"--zizmor reads the JSON"},
			fails:    true,
		},
		{
			name:     ".github/zizmor.yml is passed via --config",
			workflow: cleanPedantic,
			config:   map[string]string{".github/zizmor.yml": "rules: ["},
			fails:    true,
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			dir := t.TempDir()
			writeFile(t, filepath.Join(dir, ".github", "workflows", "ci.yml"), tc.workflow)
			if tc.script {
				writeFile(t, filepath.Join(dir, "scripts", "check-workflows.ts"), checkWorkflows)
			}

			for rel, content := range tc.config {
				writeFile(t, filepath.Join(dir, rel), content)
			}

			cmd := exec.CommandContext(t.Context(), "make", "-s", "-f", makefile, "zizmor")
			cmd.Dir = dir
			cmd.Env = []string{"PATH=" + os.Getenv("PATH"), "HOME=" + dir}

			out, err := cmd.CombinedOutput()
			if (err != nil) != tc.fails {
				t.Errorf("make zizmor: err=%v, want fails=%t\n%s", err, tc.fails, out)
			}

			for _, want := range tc.want {
				if !strings.Contains(string(out), want) {
					t.Errorf("make zizmor output missing %q:\n%s", want, out)
				}
			}
		})
	}
}

// TestMakefileDockerGate verifies make docker runs both hadolint and scripts/check-docker.ts,
// catching FROM debian:latest + USER root even when .hadolint.yaml turns off DL3002/DL3006/DL3007.
func TestMakefileDockerGate(t *testing.T) {
	t.Parallel()
	needTool(t, "make")
	needTool(t, "hadolint")
	needTool(t, "node")

	makefile, err := filepath.Abs(filepath.Join("templates", "Makefile"))
	if err != nil {
		t.Fatal(err)
	}

	dockerKit := filepath.Join("..", "docker")
	hadolintCfg := readFile(t, filepath.Join(dockerKit, ".hadolint.yaml"))
	checkDocker := readFile(t, filepath.Join(dockerKit, "scripts", "check-docker.ts"))
	cleanDockerfile := readFile(t, filepath.Join(dockerKit, "templates", "rust.Dockerfile"))
	cleanIgnore := readFile(t, filepath.Join(dockerKit, "templates", "rust.Dockerfile.dockerignore"))
	pinned := "FROM debian:13@sha256:" + strings.Repeat("0", 64) + "\n"
	commentOnlyCfg := "ignored:\n  # DL3006 stays on here\n  - DL3008\n"
	crlfSplitCfg := "ignored:\r\n  - DL3006\r\n"
	inlineSplitCfg := "{failure-threshold: style, ignored: [DL3006]}\n"
	jsonSplitCfg := "{\n  \"ignored\": [\n    \"DL3006\"\n  ]\n}\n"

	for _, tc := range []struct {
		name     string
		files    map[string]string
		ci       bool
		want     []string
		noCreate string
		fails    bool
	}{
		{
			name: "clean rust dockerfile passes both halves",
			files: map[string]string{
				"Dockerfile":              cleanDockerfile,
				".dockerignore":           cleanIgnore,
				".hadolint.yaml":          hadolintCfg,
				"Dockerfile.j2":           "NOT VALID {{ j2 }}\n",
				"Dockerfile.jinja":        "NOT VALID {{ jinja }}\n",
				"Dockerfile.tmpl":         "NOT VALID {{ tmpl }}\n",
				"Dockerfile.tpl":          "NOT VALID {{ tpl }}\n",
				"scripts/check-docker.ts": checkDocker,
			},
		},
		{
			name: "latest and root caught by combined gate",
			files: map[string]string{
				"Dockerfile":              "FROM debian:latest\nUSER root\n",
				".dockerignore":           cleanIgnore,
				".hadolint.yaml":          hadolintCfg,
				"scripts/check-docker.ts": checkDocker,
			},
			want:  []string{"pinned-image", "final-user"},
			fails: true,
		},
		{
			name: "non-root and suffixed dockerfiles caught by check-docker alongside hadolint",
			files: map[string]string{
				"services/api/Dockerfile": "FROM debian:latest\nUSER root\n",
				"Dockerfile.prod":         "FROM debian:latest\nUSER root\n",
				"Containerfile":           "FROM debian:latest\nUSER root\n",
				"app.dockerfile":          "FROM debian:latest\nUSER root\n",
				".dockerignore":           cleanIgnore,
				".hadolint.yaml":          hadolintCfg,
				"scripts/check-docker.ts": checkDocker,
			},
			want:  []string{"services/api/Dockerfile", "Dockerfile.prod", "Containerfile", "app.dockerfile"},
			fails: true,
		},
		{
			name: "hadolint failure fails target alongside clean check-docker",
			files: map[string]string{
				"Dockerfile":              pinned + "RUN sudo true\nUSER 65532:65532\n",
				".dockerignore":           cleanIgnore,
				".hadolint.yaml":          hadolintCfg,
				"scripts/check-docker.ts": checkDocker,
			},
			want:  []string{"DL3004"},
			fails: true,
		},
		{
			name: "inline hadolint ignore rejected without .hadolint.yaml",
			files: map[string]string{
				"Dockerfile":              pinned + "# hadolint ignore=DL3004\nRUN sudo true\nUSER 65532:65532\n",
				".dockerignore":           cleanIgnore,
				"scripts/check-docker.ts": checkDocker,
			},
			want:  []string{"DL3004"},
			fails: true,
		},
		{
			name: "inline hadolint ignore rejected with a config that allows it",
			files: map[string]string{
				"Dockerfile":              pinned + "# hadolint ignore=DL3004\nRUN sudo true\nUSER 65532:65532\n",
				".dockerignore":           cleanIgnore,
				".hadolint.yaml":          commentOnlyCfg,
				"scripts/check-docker.ts": checkDocker,
			},
			want:  []string{"DL3004"},
			fails: true,
		},
		{
			name: "dash-prefixed dockerfile and metacharacter compose filename handled safely",
			files: map[string]string{
				"-h.Dockerfile":              "FROM debian:latest\nUSER root\n",
				"compose.$(touch pwned).yml": "services:\n  app:\n    image: nginx:1.27@sha256:" + strings.Repeat("0", 64) + "\n",
				"scripts/check-docker.ts":    checkDocker,
			},
			want:     []string{"DL3007", "pinned-image"},
			noCreate: "pwned",
			fails:    true,
		},
		{
			name: "hadolint config without check-docker.ts fails",
			files: map[string]string{
				"Dockerfile":     "FROM debian:latest\nUSER root\n",
				".hadolint.yaml": hadolintCfg,
			},
			want:  []string{"scripts/check-docker.ts"},
			fails: true,
		},
		{
			name: "CRLF hadolint config without check-docker.ts fails",
			files: map[string]string{
				"Dockerfile":     "FROM debian\nUSER 65532:65532\n",
				".hadolint.yaml": crlfSplitCfg,
			},
			want:  []string{"scripts/check-docker.ts"},
			fails: true,
		},
		{
			name: "inline YAML flow hadolint config without check-docker.ts fails",
			files: map[string]string{
				"Dockerfile":     "FROM debian\nUSER 65532:65532\n",
				".hadolint.yaml": inlineSplitCfg,
			},
			want:  []string{"scripts/check-docker.ts"},
			fails: true,
		},
		{
			name: "quoted multi-line hadolint config without check-docker.ts fails",
			files: map[string]string{
				"Dockerfile":     "FROM debian\nUSER 65532:65532\n",
				".hadolint.yaml": jsonSplitCfg,
			},
			want:  []string{"scripts/check-docker.ts"},
			fails: true,
		},
		{
			name: "comment-only DL3006 in .hadolint.yaml warns locally without check-docker.ts",
			files: map[string]string{
				"Dockerfile":     pinned + "USER 65532:65532\n",
				".hadolint.yaml": commentOnlyCfg,
			},
			want: []string{"did NOT run"},
		},
		{
			name: "compose without check-docker.ts warns locally",
			files: map[string]string{
				"compose.yml": "services:\n  app:\n    image: nginx:1.27@sha256:" + strings.Repeat("0", 64) + "\n",
			},
			want: []string{"did NOT run"},
		},
		{
			name: "compose without check-docker.ts fails in CI",
			files: map[string]string{
				"compose.yml": "services:\n  app:\n    image: nginx:1.27@sha256:" + strings.Repeat("0", 64) + "\n",
			},
			ci:    true,
			want:  []string{"scripts/check-docker.ts"},
			fails: true,
		},
		{
			name: "compose violation caught without Dockerfile",
			files: map[string]string{
				"compose.yml":             "services:\n  app:\n    image: nginx:1.27@sha256:" + strings.Repeat("0", 64) + "\n    privileged: true\n",
				"scripts/check-docker.ts": checkDocker,
			},
			want:  []string{"compose-privileged"},
			fails: true,
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			dir := t.TempDir()
			for rel, content := range tc.files {
				writeFile(t, filepath.Join(dir, rel), content)
			}

			cmd := exec.CommandContext(t.Context(), "make", "-s", "-f", makefile, "docker")
			cmd.Dir = dir

			env := []string{"PATH=" + os.Getenv("PATH"), "HOME=" + os.Getenv("HOME")}
			if tc.ci {
				env = append(env, "CI=1")
			}

			cmd.Env = env

			out, err := cmd.CombinedOutput()
			if (err != nil) != tc.fails {
				t.Errorf("make docker: err=%v, want fails=%t\n%s", err, tc.fails, out)
			}

			for _, want := range tc.want {
				if !strings.Contains(string(out), want) {
					t.Errorf("make docker output missing %q:\n%s", want, out)
				}
			}

			if tc.noCreate != "" {
				if _, statErr := os.Stat(filepath.Join(dir, tc.noCreate)); statErr == nil {
					t.Errorf("command injection created %s", tc.noCreate)
				}
			}
		})
	}
}

// TestInstallWithoutPrefixOnPath runs the installer's last step on a computer whose
// PATH doesn't have $PREFIX/bin yet, where cargo has to find its clippy subcommand.
func TestInstallWithoutPrefixOnPath(t *testing.T) {
	t.Parallel()
	needTool(t, "rustc")

	sysroot, err := runIn(t, ".", "rustc", "--print", "sysroot")
	if err != nil {
		t.Fatalf("rustc --print sysroot: %v\n%s", err, sysroot)
	}

	prefix := t.TempDir()
	// The release is there already, so the script downloads nothing.
	if err := os.Symlink(strings.TrimSpace(sysroot), filepath.Join(prefix, "rust-"+load(t).Decisions.Rust)); err != nil {
		t.Fatal(err)
	}

	cmd := exec.CommandContext(t.Context(), "/bin/sh", filepath.Join("scripts", "install-rust.sh"))
	cmd.Env = []string{"PATH=/usr/bin:/bin", "HOME=" + t.TempDir(), "PREFIX=" + prefix}

	out, err := cmd.CombinedOutput()
	if err != nil || !strings.Contains(string(out), "clippy "+load(t).ClippyVer) {
		t.Errorf("install-rust.sh: %v\n%s", err, out)
	}
}

// TestQuickStartCopiesWhatMakeReads finds each config file that the Makefile names
// in the commands of the Quick start.
func TestQuickStartCopiesWhatMakeReads(t *testing.T) {
	t.Parallel()

	readme := readFile(t, "README.md")
	makefile := readFile(t, filepath.Join("templates", "Makefile"))

	files := regexp.MustCompile(`[\w./-]+\.(?:toml|yaml)\b`).FindAllString(makefile, -1)
	if !slices.Contains(files, ".betterleaks.toml") {
		t.Fatalf("the Makefile names %v, and no .betterleaks.toml", files)
	}

	for _, file := range files {
		if !regexp.MustCompile(`(?m)^\s*cp \S+ ` + regexp.QuoteMeta(file) + `$`).MatchString(readme) {
			t.Errorf("README.md has no `cp <kit file> %s`, which the Makefile reads", file)
		}
	}
}

// TestStarterPassesItsOwnChecks sets up the starter as the Quick start says and runs
// the checks of `make verify` on it. It downloads crates, so it needs KIT_ONLINE=1.
func TestStarterPassesItsOwnChecks(t *testing.T) {
	t.Parallel()

	if os.Getenv("KIT_ONLINE") == "" {
		t.Skip("set KIT_ONLINE=1 to build the starter with its crates")
	}

	for _, tool := range []string{"cargo", "cargo-nextest", "cargo-deny", "cargo-machete"} {
		needTool(t, tool)
	}

	dir := t.TempDir()
	if err := os.CopyFS(dir, os.DirFS(filepath.Join("templates", "service"))); err != nil {
		t.Fatal(err)
	}

	if err := os.CopyFS(dir, os.DirFS(filepath.Join("profiles", "service"))); err != nil {
		t.Fatal(err)
	}

	manifest := readFile(t, filepath.Join(dir, "Cargo.toml")) + "\n[lints]\nworkspace = true\n\n[workspace]\n\n" +
		readFile(t, filepath.Join(dir, "Cargo.lints.toml"))
	writeFile(t, filepath.Join(dir, "Cargo.toml"), manifest)

	for _, command := range [][]string{
		{"cargo", "generate-lockfile"},
		{"cargo", "fmt", "--all", "--", "--check"},
		{"cargo", "clippy", "--workspace", "--all-targets", "--locked", "--", "-D", "warnings"},
		// nextest fails when there is no test to run.
		{"cargo", "nextest", "run", "--workspace", "--locked"},
		{"cargo", "deny", "check", "bans", "licenses", "sources"},
		{"cargo", "machete"},
	} {
		out, err := runIn(t, dir, command[0], command[1:]...)
		if err != nil {
			t.Errorf("%s: %v\n%s", strings.Join(command, " "), err, out)
		}

		if command[1] == "clippy" && strings.Contains(out, "warning:") {
			t.Errorf("cargo clippy prints warnings:\n%s", out)
		}
	}
}
