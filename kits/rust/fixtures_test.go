package rust

import (
	"bytes"
	"encoding/json/v2"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
)

type wantFinding struct {
	line int
	rule string
}

func parseWants(t *testing.T, path string) []wantFinding {
	t.Helper()

	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}

	var wants []wantFinding

	re := regexp.MustCompile(`//\s*want\s+([a-z0-9_:-]+)\s*$`)
	for i, line := range strings.Split(string(data), "\n") {
		if m := re.FindStringSubmatch(line); m != nil {
			wants = append(wants, wantFinding{line: i + 1, rule: m[1]})
		}
	}

	return wants
}

func buildFixtureWorkspace(t *testing.T, profile, srcFile string, withChrono bool) string {
	t.Helper()

	dir := t.TempDir()
	stubsAbs, err := filepath.Abs(filepath.Join("testdata", "fixtures", "stubs"))
	if err != nil {
		t.Fatal(err)
	}

	lints, err := os.ReadFile(filepath.Join("profiles", profile, "Cargo.lints.toml"))
	if err != nil {
		t.Fatal(err)
	}

	// Copy clippy.toml, deny.toml, and .cargo/config.toml from the rendered profile.
	for _, rel := range []string{"clippy.toml", "deny.toml", filepath.Join(".cargo", "config.toml")} {
		data, err := os.ReadFile(filepath.Join("profiles", profile, rel))
		if err != nil {
			t.Fatal(err)
		}

		dst := filepath.Join(dir, rel)
		if err := os.MkdirAll(filepath.Dir(dst), 0o750); err != nil {
			t.Fatal(err)
		}

		if err := os.WriteFile(dst, data, 0o600); err != nil {
			t.Fatal(err)
		}
	}

	src, err := os.ReadFile(srcFile)
	if err != nil {
		t.Fatal(err)
	}

	// Off for a fixture that doesn't use it, as in most services: the ban of a path that isn't there must not warn.
	features := ""
	if bytes.Contains(src, []byte("reqwest::blocking")) {
		features = `, features = ["blocking"]`
	}

	var deps strings.Builder
	fmt.Fprintf(&deps, "reqwest = { path = %q%s }\n", filepath.Join(stubsAbs, "reqwest"), features)

	for _, crate := range []string{"axum", "hmac", "md5", "sha1", "sha2", "sqlx"} {
		fmt.Fprintf(&deps, "%s = { path = %q }\n", crate, filepath.Join(stubsAbs, crate))
	}

	if withChrono {
		fmt.Fprintf(&deps, "chrono = { path = %q }\n", filepath.Join(stubsAbs, "chrono"))
	}

	rootCargo := fmt.Sprintf(`[workspace]
members = ["fixture"]
resolver = "3"

%s`, string(lints))
	if err := os.WriteFile(filepath.Join(dir, "Cargo.toml"), []byte(rootCargo), 0o600); err != nil {
		t.Fatal(err)
	}

	memberCargo := fmt.Sprintf(`[package]
name = "fixture"
version = "0.1.0"
edition = "2024"
license = "MIT"
publish = false

[lints]
workspace = true

[dependencies]
%s`, deps.String())

	memberDir := filepath.Join(dir, "fixture", "src")
	if err := os.MkdirAll(memberDir, 0o750); err != nil {
		t.Fatal(err)
	}

	if err := os.WriteFile(filepath.Join(dir, "fixture", "Cargo.toml"), []byte(memberCargo), 0o600); err != nil {
		t.Fatal(err)
	}

	if err := os.WriteFile(filepath.Join(memberDir, "lib.rs"), src, 0o600); err != nil {
		t.Fatal(err)
	}

	// A build script talks to cargo through println!.
	writeFile(t, filepath.Join(dir, "fixture", "build.rs"), "fn main() {\n    println!(\"cargo::rerun-if-changed=build.rs\");\n}\n")

	// README.md says to expect the lint for the helpers of a workspace member's integration tests.
	writeFile(t, filepath.Join(dir, "fixture", "tests", "orders.rs"), `#![expect(clippy::unwrap_used, reason = "a helper that fails stops its test")]

mod common;

fn port(text: &str) -> u16 {
    text.parse().unwrap()
}

#[test]
fn reads_a_port() {
    assert_eq!(port("80"), common::port("80"));
}
`)
	writeFile(t, filepath.Join(dir, "fixture", "tests", "common", "mod.rs"), `pub fn port(text: &str) -> u16 {
    text.parse().unwrap()
}
`)

	return dir
}

type clippyMsg struct {
	Reason  string `json:"reason"`
	Message struct {
		Level string `json:"level"`
		Code  *struct {
			Code string `json:"code"`
		} `json:"code"`
		Spans []struct {
			FileName  string `json:"file_name"`
			LineStart int    `json:"line_start"`
			IsPrimary bool   `json:"is_primary"`
		} `json:"spans"`
	} `json:"message"`
}

func runClippyJSON(t *testing.T, dir string, allTargets bool) (findings map[int][]string, exitCode int, raw string) {
	t.Helper()

	args := []string{"clippy", "--offline", "--message-format=json"}
	if allTargets {
		args = append(args, "--all-targets")
	}

	args = append(args, "--", "-D", "warnings")

	var stdout, stderr bytes.Buffer

	cmd := exec.CommandContext(t.Context(), "cargo", args...)
	cmd.Dir = dir
	cmd.Stdout, cmd.Stderr = &stdout, &stderr

	err := cmd.Run()
	if err != nil {
		var exit *exec.ExitError
		if !errors.As(err, &exit) {
			t.Fatalf("cargo clippy failed to start: %v", err)
		}

		exitCode = exit.ExitCode()
	}

	findings = map[int][]string{}

	for line := range strings.Lines(stdout.String()) {
		var msg clippyMsg
		if jsonErr := json.Unmarshal([]byte(line), &msg); jsonErr != nil || msg.Reason != "compiler-message" {
			continue
		}

		if msg.Message.Code == nil || (msg.Message.Level != "error" && msg.Message.Level != "warning") {
			continue
		}

		for _, sp := range msg.Message.Spans {
			if sp.IsPrimary && strings.HasSuffix(sp.FileName, "lib.rs") {
				findings[sp.LineStart] = append(findings[sp.LineStart], msg.Message.Code.Code)
			}
		}
	}

	return findings, exitCode, stdout.String() + "\n" + stderr.String()
}

// TestClippyFlaggedFixture runs real cargo clippy with the rendered service
// profile over testdata/fixtures/flagged/clippy_service.rs and verifies every
// // want line is reported by the expected lint.
func TestClippyFlaggedFixture(t *testing.T) {
	t.Parallel()

	if _, err := exec.LookPath("cargo"); err != nil {
		if os.Getenv("CI") != "" {
			t.Fatal("cargo is required in CI")
		}

		t.Skip("cargo not installed")
	}

	fixturePath := filepath.Join("testdata", "fixtures", "flagged", "clippy_service.rs")
	wants := parseWants(t, fixturePath)
	if len(wants) == 0 {
		t.Fatal("clippy_service.rs has no // want annotations")
	}

	dir := buildFixtureWorkspace(t, "service", fixturePath, false)
	findings, code, raw := runClippyJSON(t, dir, false)

	if code == 0 {
		t.Fatalf("expected cargo clippy to fail on flagged fixture, got exit 0\n%s", raw)
	}

	for _, w := range wants {
		got := findings[w.line]
		if !slices.Contains(got, w.rule) {
			t.Errorf("line %d: want %s, got %v", w.line, w.rule, got)
		}

		// A lint of its own and the list of banned methods would report one call twice.
		if w.rule != "clippy::disallowed_methods" && slices.Contains(got, "clippy::disallowed_methods") {
			t.Errorf("line %d: %s and clippy::disallowed_methods both report it", w.line, w.rule)
		}
	}
}

// TestClippyCleanFixtures runs real cargo clippy --all-targets -- -D warnings
// over the clean service and CLI fixtures and expects zero warnings/errors.
func TestClippyCleanFixtures(t *testing.T) {
	t.Parallel()

	if _, err := exec.LookPath("cargo"); err != nil {
		if os.Getenv("CI") != "" {
			t.Fatal("cargo is required in CI")
		}

		t.Skip("cargo not installed")
	}

	for _, tc := range []struct {
		name    string
		profile string
		fixture string
	}{
		{"service", "service", filepath.Join("testdata", "fixtures", "clean", "service_clean.rs")},
		{"cli", "cli", filepath.Join("testdata", "fixtures", "clean", "cli_clean.rs")},
		{"desktop", "desktop", filepath.Join("testdata", "fixtures", "clean", "desktop_clean.rs")},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			dir := buildFixtureWorkspace(t, tc.profile, tc.fixture, false)
			findings, code, raw := runClippyJSON(t, dir, true)
			if code != 0 || len(findings) > 0 {
				t.Errorf("%s clean fixture failed (exit %d): %v\n%s", tc.name, code, findings, raw)
			}

			// Such as a banned path that a crate has only with a feature on: no span points at the fixture.
			if strings.Contains(raw, `"level":"warning"`) {
				t.Errorf("%s clean fixture prints warnings:\n%s", tc.name, raw)
			}
		})
	}
}

// TestOpengrepFixtures runs real Opengrep 2.3.0 over the flagged and clean
// Rust fixtures and verifies exact line-to-rule matches on flagged and zero
// findings on clean.
func TestOpengrepFixtures(t *testing.T) {
	t.Parallel()

	config, err := filepath.Abs(filepath.Join("opengrep", "request-input.yaml"))
	if err != nil {
		t.Fatal(err)
	}

	flaggedPath := filepath.Join("testdata", "fixtures", "flagged", "opengrep_security.rs")
	wants := parseWants(t, flaggedPath)

	var stdout, stderr bytes.Buffer

	cmd := exec.CommandContext(
		t.Context(),
		"opengrep",
		"scan",
		"--config", config,
		"--no-rewrite-rule-ids",
		"--no-git-ignore",
		"--quiet",
		"--json",
		flaggedPath,
	)
	cmd.Stdout, cmd.Stderr = &stdout, &stderr

	err = cmd.Run()

	var exit *exec.ExitError
	if err != nil && (!errors.As(err, &exit) || exit.ExitCode() != 1) {
		t.Fatalf("opengrep failed: %v\n%s%s", err, stdout.String(), stderr.String())
	}

	var parsed struct {
		Results []struct {
			CheckID string `json:"check_id"`
			Start   struct {
				Line int `json:"line"`
			} `json:"start"`
		} `json:"results"`
	}
	if err := json.Unmarshal(stdout.Bytes(), &parsed); err != nil {
		t.Fatalf("parse opengrep output: %v\n%s", err, stdout.String())
	}

	gotByLine := map[int][]string{}
	for _, r := range parsed.Results {
		gotByLine[r.Start.Line] = append(gotByLine[r.Start.Line], r.CheckID)
	}

	for _, w := range wants {
		if !slices.Contains(gotByLine[w.line], w.rule) {
			t.Errorf("opengrep_security.rs:%d: want %s, got %v", w.line, w.rule, gotByLine[w.line])
		}
	}

	if len(parsed.Results) != len(wants) {
		t.Errorf("opengrep_security.rs: got %d findings (%v), want %d (%v)", len(parsed.Results), gotByLine, len(wants), wants)
	}

	// Clean fixtures must produce zero Opengrep findings.
	cleanDir, err := filepath.Abs(filepath.Join("testdata", "fixtures", "clean"))
	if err != nil {
		t.Fatal(err)
	}

	if got := runOpengrep(t, cleanDir, config); len(got) > 0 {
		t.Errorf("clean fixtures triggered opengrep rules: %v", got)
	}
}

// TestCargoDenyBans proves the rendered deny.toml rejects banned crates
// (such as chrono) with an actionable message naming the pick (jiff), and
// passes when no banned crates are present.
func TestCargoDenyBans(t *testing.T) {
	t.Parallel()

	if _, err := exec.LookPath("cargo-deny"); err != nil {
		if os.Getenv("CI") != "" {
			t.Fatal("cargo-deny is required in CI")
		}

		t.Skip("cargo-deny not installed")
	}

	cleanSrc := filepath.Join("testdata", "fixtures", "clean", "cli_clean.rs")

	// 1. Flagged workspace depending on banned `chrono`.
	badDir := buildFixtureWorkspace(t, "service", cleanSrc, true)
	cmd := exec.CommandContext(t.Context(), "cargo", "deny", "check", "bans")
	cmd.Dir = badDir
	out, err := cmd.CombinedOutput()
	if err == nil {
		t.Fatalf("expected cargo-deny to reject banned crate chrono, got exit 0:\n%s", string(out))
	}

	if !strings.Contains(string(out), "Use jiff") {
		t.Errorf("expected cargo-deny message to name pick 'jiff', got:\n%s", string(out))
	}
}

// denyWorkspace is a workspace of offline stand-ins for what sqlx and reqwest bring with
// them, and a private crate that depends on the given members by path, with no version.
func denyWorkspace(t *testing.T, deps ...string) string {
	t.Helper()

	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, "deny.toml"), readFile(t, filepath.Join("profiles", "service", "deny.toml")))
	writeFile(t, filepath.Join(dir, "Cargo.toml"), "[workspace]\nmembers = [\"*\"]\nresolver = \"3\"\n")

	member := func(name, license string, deps ...string) {
		var manifest strings.Builder

		fmt.Fprintf(&manifest, "[package]\nname = %q\nversion = \"0.1.0\"\nedition = \"2024\"\nlicense = %q\npublish = false\n\n[dependencies]\n", name, license)

		for _, dep := range deps {
			fmt.Fprintf(&manifest, "%s = { path = %q }\n", dep, "../"+dep)
		}

		writeFile(t, filepath.Join(dir, name, "Cargo.toml"), manifest.String())
		writeFile(t, filepath.Join(dir, name, "src", "lib.rs"), "")
	}

	member("md-5", "MIT OR Apache-2.0")
	member("sha1", "MIT OR Apache-2.0")
	member("sqlx-postgres", "MIT OR Apache-2.0", "md-5")
	member("sqlx-mysql", "MIT OR Apache-2.0", "sha1")
	member("tungstenite", "MIT OR Apache-2.0", "sha1")
	member("axum", "MIT", "sha1", "tungstenite")
	member("time", "MIT OR Apache-2.0")
	member("cookie", "MIT OR Apache-2.0", "time")
	member("webpki-root-certs", "CDLA-Permissive-2.0")
	member("app", "MIT", deps...)

	return dir
}

// TestCargoDenyPicks passes what the kit's own picks depend on, and still refuses the
// same crate when the app takes it itself.
func TestCargoDenyPicks(t *testing.T) {
	t.Parallel()
	needTool(t, "cargo-deny")

	check := []string{"deny", "check", "bans", "licenses", "sources"}

	picks := denyWorkspace(t, "axum", "cookie", "sqlx-mysql", "sqlx-postgres", "webpki-root-certs")
	if out, err := runIn(t, picks, "cargo", check...); err != nil {
		t.Errorf("cargo-deny refuses the kit's own picks: %v\n%s", err, out)
	}

	for crate, reason := range map[string]string{
		"md-5": "MD5 is cryptographically broken",
		"sha1": "SHA-1 is cryptographically broken",
		"time": "Use jiff",
	} {
		out, err := runIn(t, denyWorkspace(t, crate), "cargo", check...)
		if err == nil || !strings.Contains(out, reason) {
			t.Errorf("cargo-deny lets an app depend on %s: %v\n%s", crate, err, out)
		}
	}
}

// TestOpengrepCases runs the cases beside the rules, as `opengrep test` does.
func TestOpengrepCases(t *testing.T) {
	t.Parallel()
	needTool(t, "opengrep")

	out, err := runIn(t, "opengrep", "opengrep", "test", "--timeout=30", "--config", "request-input.yaml", "request-input.rs")
	if err != nil || !strings.Contains(out, "All tests passed") {
		t.Errorf("opengrep test: %v\n%s", err, out)
	}
}
