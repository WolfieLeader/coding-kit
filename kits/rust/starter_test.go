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
// and forwards its exit code).
func analyzerBinDir(t *testing.T) string {
	t.Helper()

	bin := t.TempDir()

	args := []string{"build", "--quiet", "--locked", "--target-dir", bin}
	if os.Getenv("KIT_ONLINE") == "" {
		args = append(args, "--offline")
	}

	out, err := runIn(t, "analyzers", "cargo", args...)
	if err == nil {
		return filepath.Join(bin, "debug")
	}

	if os.Getenv("KIT_ONLINE") != "" || !strings.Contains(out, "--offline") {
		t.Fatalf("build the analyzers: %v\n%s", err, out)
	}

	stubDir := filepath.Join(bin, "stub")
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

	for _, tc := range []struct {
		name, path, code, want string
		fails                  bool
	}{
		{"clean", binDir + ":" + system, "fn main() {}\n", "", false},
		{"planted", binDir + ":" + system, "fn main() {\n    let token = fastrand::u64(..);\n}\n", "guessable-token", true},
		{"not installed", system, "fn main() {}\n", "did NOT run", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			dir := t.TempDir()
			writeFile(t, filepath.Join(dir, "src", "main.rs"), tc.code)

			cmd := exec.CommandContext(t.Context(), "make", "-f", makefile, "coding-kit")
			cmd.Dir = dir
			cmd.Env = append(os.Environ(), "PATH="+tc.path)

			out, err := cmd.CombinedOutput()
			if (err != nil) != tc.fails || !strings.Contains(string(out), tc.want) {
				t.Errorf("make coding-kit: %v, want %q in\n%s", err, tc.want, out)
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
