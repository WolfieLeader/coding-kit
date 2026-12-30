package rust

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func pythonBin(t *testing.T) string {
	t.Helper()

	for _, name := range []string{"python3", "python"} {
		if path, err := exec.LookPath(name); err == nil {
			out, err := exec.CommandContext(t.Context(), path, "-c", "import tomllib").CombinedOutput()
			if err == nil {
				return path
			}

			t.Logf("%s lacks tomllib: %s", path, strings.TrimSpace(string(out)))
		}
	}

	if os.Getenv("CI") != "" {
		t.Fatal("python3 >= 3.11 (with tomllib) is required in CI")
	}

	t.Skip("python3 >= 3.11 not installed")

	return ""
}

func writeRuneWorkspace(t *testing.T, rootTOML, coreTOML, desktopTOML, lockTOML string) string {
	t.Helper()

	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, "Cargo.toml"), rootTOML)
	writeFile(t, filepath.Join(dir, "crates", "app-core", "Cargo.toml"), coreTOML)
	writeFile(t, filepath.Join(dir, "crates", "app-core", "src", "lib.rs"), "")
	writeFile(t, filepath.Join(dir, "apps", "desktop", "Cargo.toml"), desktopTOML)
	writeFile(t, filepath.Join(dir, "apps", "desktop", "src", "main.rs"), "fn main() {}\n")

	if lockTOML != "" {
		writeFile(t, filepath.Join(dir, "Cargo.lock"), lockTOML)
	}

	return dir
}

// TestRuneWorkspaceGuardrail verifies templates/rune/check-workspace.py passes clean
// headless-first Rune workspaces and catches every planted violation.
func TestRuneWorkspaceGuardrail(t *testing.T) {
	t.Parallel()

	py := pythonBin(t)
	script, err := filepath.Abs(filepath.Join("templates", "rune", "check-workspace.py"))
	if err != nil {
		t.Fatal(err)
	}

	const revA = "a0fe85fd88fafac697e5b502072a240e8b04ac69"
	const revB = "1111111111111111111111111111111111111111"

	cleanRoot := `[workspace]
resolver = "3"
members = ["crates/*", "apps/*"]

[workspace.lints.rust]
unsafe_op_in_unsafe_fn = "deny"

[workspace.dependencies]
rune = { git = "https://github.com/anomalyco/rune", rev = "` + revA + `" }
rune-kit = { git = "https://github.com/anomalyco/rune", rev = "` + revA + `" }
`
	cleanCore := `[package]
name = "app-core"
version = "0.1.0"
edition = "2024"

[lints]
workspace = true

[dependencies]
serde = "1"
`
	cleanDesktop := `[package]
name = "app-desktop"
version = "0.1.0"
edition = "2024"

[lints]
workspace = true

[dependencies]
app-core = { path = "../../crates/app-core" }
rune = { git = "https://github.com/anomalyco/rune.git", rev = "` + revA + `" }
`
	cleanLock := `version = 4

[[package]]
name = "rune"
version = "0.1.0"
source = "git+https://github.com/anomalyco/rune?rev=` + revA + `#` + revA + `"
`

	// 1. Clean workspace passes.
	cleanDir := writeRuneWorkspace(t, cleanRoot, cleanCore, cleanDesktop, cleanLock)
	if out, err := runIn(t, cleanDir, py, script); err != nil {
		t.Fatalf("clean workspace failed: %v\n%s", err, out)
	}

	// 2. Planted violations must each fail with a clear diagnostic.
	cases := []struct {
		name        string
		root        string
		core        string
		desktop     string
		lock        string
		wantMessage string
	}{
		{
			name:        "core depends on rune",
			root:        cleanRoot,
			core:        cleanCore + "rune = { workspace = true }\n",
			desktop:     cleanDesktop,
			lock:        cleanLock,
			wantMessage: "headless-first violation",
		},
		{
			name:        "core depends on winit",
			root:        cleanRoot,
			core:        cleanCore + "winit = \"0.30\"\n",
			desktop:     cleanDesktop,
			lock:        cleanLock,
			wantMessage: "must not depend on UI crate `winit`",
		},
		{
			name:        "unpinned rune branch",
			root:        strings.ReplaceAll(cleanRoot, `rev = "`+revA+`"`, `branch = "dev"`),
			core:        cleanCore,
			desktop:     cleanDesktop,
			lock:        cleanLock,
			wantMessage: "missing `rev`",
		},
		{
			name:        "mismatched rune rev across members",
			root:        cleanRoot,
			core:        cleanCore,
			desktop:     strings.ReplaceAll(cleanDesktop, revA, revB),
			lock:        cleanLock,
			wantMessage: "Rune git pins differ",
		},
		{
			name:        "Cargo.lock rev drift",
			root:        cleanRoot,
			core:        cleanCore,
			desktop:     cleanDesktop,
			lock:        strings.ReplaceAll(cleanLock, revA, revB),
			wantMessage: "does not match manifest pin",
		},
		{
			name:        "member missing workspace lints",
			root:        cleanRoot,
			core:        strings.ReplaceAll(cleanCore, "[lints]\nworkspace = true\n", ""),
			desktop:     cleanDesktop,
			lock:        cleanLock,
			wantMessage: "missing `[lints] workspace = true`",
		},
		{
			name:        "core depends on renamed workspace rune dep",
			root:        cleanRoot + "ui_fw = { package = \"rune\", git = \"https://github.com/anomalyco/rune\", rev = \"" + revA + "\" }\n",
			core:        cleanCore + "ui_fw = { workspace = true }\n",
			desktop:     cleanDesktop,
			lock:        cleanLock,
			wantMessage: "headless-first violation",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			dir := writeRuneWorkspace(t, tc.root, tc.core, tc.desktop, tc.lock)
			out, err := runIn(t, dir, py, script)
			if err == nil {
				t.Fatalf("expected failure for %s, got exit 0:\n%s", tc.name, out)
			}

			if !strings.Contains(out, tc.wantMessage) {
				t.Errorf("got %q, want substring %q", out, tc.wantMessage)
			}
		})
	}

	// 3. Transitive local UI dependency (`app-core -> ui-shared -> rune`).
	t.Run("transitive local UI dep", func(t *testing.T) {
		t.Parallel()

		dir := writeRuneWorkspace(
			t,
			cleanRoot,
			cleanCore+"ui-shared = { path = \"../ui-shared\" }\n",
			cleanDesktop,
			cleanLock,
		)
		writeFile(t, filepath.Join(dir, "crates", "ui-shared", "Cargo.toml"), `[package]
name = "ui-shared"
version = "0.1.0"
edition = "2024"

[lints]
workspace = true

[dependencies]
rune = { workspace = true }
`)
		writeFile(t, filepath.Join(dir, "crates", "ui-shared", "src", "lib.rs"), "")
		out, err := runIn(t, dir, py, script)
		if err == nil || !strings.Contains(out, "headless-first violation") || !strings.Contains(out, "ui-shared") {
			t.Fatalf("expected transitive UI dep failure, err=%v\n%s", err, out)
		}
	})

	// 4. Root package named `root-core` depending on rune.
	t.Run("root-core depends on rune", func(t *testing.T) {
		t.Parallel()

		dir := t.TempDir()
		writeFile(t, filepath.Join(dir, "Cargo.toml"), `[package]
name = "root-core"
version = "0.1.0"
edition = "2024"

[workspace]
resolver = "3"

[dependencies]
rune = { git = "https://github.com/anomalyco/rune", rev = "`+revA+`" }
`)
		writeFile(t, filepath.Join(dir, "src", "lib.rs"), "")
		out, err := runIn(t, dir, py, script)
		if err == nil || !strings.Contains(out, "headless-first violation") {
			t.Fatalf("expected root-core headless violation, err=%v\n%s", err, out)
		}
	})

	// 5. Empty glob or invalid workspace manifest exits cleanly with code 2.
	t.Run("empty glob exits 2", func(t *testing.T) {
		t.Parallel()

		dir := t.TempDir()
		writeFile(t, filepath.Join(dir, "Cargo.toml"), `[workspace]
resolver = "3"
members = ["does-not-exist/*"]
`)
		cmd := exec.CommandContext(t.Context(), py, script)
		cmd.Dir = dir
		out, err := cmd.CombinedOutput()
		if err == nil {
			t.Fatalf("expected exit 2 on empty glob, got 0:\n%s", string(out))
		}
		if cmd.ProcessState.ExitCode() != 2 {
			t.Fatalf("expected exit code 2, got %d:\n%s", cmd.ProcessState.ExitCode(), string(out))
		}
	})

	// 6. Malformed Cargo.lock types (e.g. `package = 5`) exit cleanly with code 2 and no traceback.
	t.Run("malformed Cargo.lock exits 2 cleanly", func(t *testing.T) {
		t.Parallel()

		dir := writeRuneWorkspace(t, cleanRoot, cleanCore, cleanDesktop, "package = 5\n")
		cmd := exec.CommandContext(t.Context(), py, script)
		cmd.Dir = dir
		out, err := cmd.CombinedOutput()
		if err == nil {
			t.Fatalf("expected exit 2 on malformed Cargo.lock, got 0:\n%s", string(out))
		}
		if cmd.ProcessState.ExitCode() != 2 {
			t.Fatalf("expected exit code 2, got %d:\n%s", cmd.ProcessState.ExitCode(), string(out))
		}
		if strings.Contains(string(out), "Traceback") {
			t.Fatalf("unexpected Python traceback:\n%s", string(out))
		}
	})

	// 7. Excluded local path crate depending on rune is still caught transitively.
	t.Run("excluded local UI crate caught transitively", func(t *testing.T) {
		t.Parallel()

		excludedRoot := strings.Replace(
			cleanRoot,
			`members = ["crates/*", "apps/*"]`,
			"members = [\"crates/*\", \"apps/*\"]\nexclude = [\"crates/excluded-ui\"]",
			1,
		)
		dir := writeRuneWorkspace(
			t,
			excludedRoot,
			cleanCore+"excluded-ui = { path = \"../excluded-ui\" }\n",
			cleanDesktop,
			cleanLock,
		)
		writeFile(t, filepath.Join(dir, "crates", "excluded-ui", "Cargo.toml"), `[package]
name = "excluded-ui"
version = "0.1.0"
edition = "2024"

[dependencies]
rune = { git = "https://github.com/anomalyco/rune", rev = "`+revA+`" }
`)
		writeFile(t, filepath.Join(dir, "crates", "excluded-ui", "src", "lib.rs"), "")
		out, err := runIn(t, dir, py, script)
		if err == nil || !strings.Contains(out, "headless-first violation") || !strings.Contains(out, "excluded-ui") {
			t.Fatalf("expected excluded local UI crate violation, err=%v\n%s", err, out)
		}
	})
}

// TestRuneLayoutStarterCompilesAndRuns formats, lints, and runs the size_of + headless
// smoke starter under the rendered desktop profile.
func TestRuneLayoutStarterCompilesAndRuns(t *testing.T) {
	t.Parallel()
	needTool(t, "rustfmt")
	needTool(t, "cargo")

	starter := filepath.Join("templates", "rune", "headless_and_layout_test.rs")
	config := filepath.Join("profiles", "desktop", "rustfmt.toml")

	if out, err := runIn(t, ".", "rustfmt", "--check", "--config-path", config, starter); err != nil {
		t.Errorf("rustfmt --check %s: %v\n%s", starter, err, out)
	}

	dir := t.TempDir()
	lints := readFile(t, filepath.Join("profiles", "desktop", "Cargo.lints.toml"))
	writeFile(t, filepath.Join(dir, "clippy.toml"), readFile(t, filepath.Join("profiles", "desktop", "clippy.toml")))
	writeFile(t, filepath.Join(dir, "Cargo.toml"), "[package]\nname = \"rune-starter-probe\"\nversion = \"0.1.0\"\nedition = \"2024\"\n\n[lints]\nworkspace = true\n\n[workspace]\n\n"+lints)
	writeFile(t, filepath.Join(dir, "src", "lib.rs"), "")
	writeFile(t, filepath.Join(dir, "tests", "layout.rs"), readFile(t, starter))

	if out, err := runIn(t, dir, "cargo", "test", "--offline"); err != nil {
		t.Fatalf("cargo test starter: %v\n%s", err, out)
	}

	// Verify headless smoke path executes end-to-end against a mock Rune CLI emitting PNG + JSON.
	fakeBin := filepath.Join(dir, "fake-rune-app.sh")
	writeFile(t, fakeBin, `#!/bin/sh
set -eu
snap=""
tree=""
while [ $# -gt 0 ]; do
  case "$1" in
    --snap) snap="$2"; shift 2 ;;
    --tree) tree="$2"; shift 2 ;;
    *) shift ;;
  esac
done
printf '\211PNG\r\n\032\nfake' > "$snap"
printf '{"nodes":[]}\n' > "$tree"
`)
	if err := os.Chmod(fakeBin, 0o700); err != nil {
		t.Fatal(err)
	}

	cmd := exec.CommandContext(t.Context(), "cargo", "test", "--offline", "--test", "layout", "headless_snapshot_and_tree_smoke")
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "RUNE_APP_BIN="+fakeBin)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("headless smoke test failed: %v\n%s", err, string(out))
	}
}

// TestDesktopDenyProfile verifies profiles/desktop/deny.toml permits native-tls (for OS
// root stores) while still banning openssl-sys and chrono.
func TestDesktopDenyProfile(t *testing.T) {
	t.Parallel()
	needTool(t, "cargo-deny")

	makeWS := func(dep string) string {
		dir := t.TempDir()
		writeFile(t, filepath.Join(dir, "deny.toml"), readFile(t, filepath.Join("profiles", "desktop", "deny.toml")))
		writeFile(t, filepath.Join(dir, "Cargo.toml"), "[workspace]\nmembers = [\"*\"]\nresolver = \"3\"\n")
		writeFile(t, filepath.Join(dir, dep, "Cargo.toml"), "[package]\nname = \""+dep+"\"\nversion = \"0.1.0\"\nedition = \"2024\"\nlicense = \"MIT\"\npublish = false\n")
		writeFile(t, filepath.Join(dir, dep, "src", "lib.rs"), "")
		writeFile(t, filepath.Join(dir, "app", "Cargo.toml"), "[package]\nname = \"app\"\nversion = \"0.1.0\"\nedition = \"2024\"\nlicense = \"MIT\"\npublish = false\n\n[dependencies]\n"+dep+" = { path = \"../"+dep+"\" }\n")
		writeFile(t, filepath.Join(dir, "app", "src", "lib.rs"), "")
		return dir
	}

	// native-tls pulling openssl + openssl-sys transitively (Linux graph) is permitted in desktop profile.
	nativeTLSWS := t.TempDir()
	writeFile(t, filepath.Join(nativeTLSWS, "deny.toml"), readFile(t, filepath.Join("profiles", "desktop", "deny.toml")))
	writeFile(t, filepath.Join(nativeTLSWS, "Cargo.toml"), "[workspace]\nmembers = [\"*\"]\nresolver = \"3\"\n")
	writeFile(t, filepath.Join(nativeTLSWS, "openssl-sys", "Cargo.toml"), "[package]\nname = \"openssl-sys\"\nversion = \"0.1.0\"\nedition = \"2024\"\nlicense = \"MIT\"\npublish = false\n")
	writeFile(t, filepath.Join(nativeTLSWS, "openssl-sys", "src", "lib.rs"), "")
	writeFile(t, filepath.Join(nativeTLSWS, "openssl", "Cargo.toml"), "[package]\nname = \"openssl\"\nversion = \"0.1.0\"\nedition = \"2024\"\nlicense = \"MIT\"\npublish = false\n\n[dependencies]\nopenssl-sys = { path = \"../openssl-sys\" }\n")
	writeFile(t, filepath.Join(nativeTLSWS, "openssl", "src", "lib.rs"), "")
	writeFile(t, filepath.Join(nativeTLSWS, "native-tls", "Cargo.toml"), "[package]\nname = \"native-tls\"\nversion = \"0.1.0\"\nedition = \"2024\"\nlicense = \"MIT\"\npublish = false\n\n[dependencies]\nopenssl = { path = \"../openssl\" }\nopenssl-sys = { path = \"../openssl-sys\" }\n")
	writeFile(t, filepath.Join(nativeTLSWS, "native-tls", "src", "lib.rs"), "")
	writeFile(t, filepath.Join(nativeTLSWS, "app", "Cargo.toml"), "[package]\nname = \"app\"\nversion = \"0.1.0\"\nedition = \"2024\"\nlicense = \"MIT\"\npublish = false\n\n[dependencies]\nnative-tls = { path = \"../native-tls\" }\n")
	writeFile(t, filepath.Join(nativeTLSWS, "app", "src", "lib.rs"), "")

	if out, err := runIn(t, nativeTLSWS, "cargo", "deny", "check", "bans", "licenses", "sources"); err != nil {
		t.Errorf("desktop deny.toml should allow native-tls with its openssl wrapper graph: %v\n%s", err, out)
	}

	// Direct openssl, openssl-sys, and chrono remain denied.
	for crate, want := range map[string]string{
		"openssl":     "Use rustls or platform native-tls",
		"openssl-sys": "Use rustls or platform native-tls",
		"chrono":      "Use jiff",
	} {
		out, err := runIn(t, makeWS(crate), "cargo", "deny", "check", "bans")
		if err == nil || !strings.Contains(out, want) {
			t.Errorf("desktop deny.toml should ban %s (%q): err=%v\n%s", crate, want, err, out)
		}
	}
}
