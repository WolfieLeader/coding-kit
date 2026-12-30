package rust

import (
	"fmt"
	"path/filepath"
	"strings"
	"testing"
)

// TestServiceMainHardening checks that the Axum service starter handles signal registration
// errors without a clean exit, sets 504 Gateway Timeout, disables Axum's 2 MiB default limit
// beside RequestBodyLimitLayer, catches panics with CatchPanicLayer, and warns on invalid
// RUST_LOG syntax.
func TestServiceMainHardening(t *testing.T) {
	t.Parallel()

	mainRS := readFile(t, filepath.Join("templates", "service", "src", "main.rs"))
	cargoTOML := readFile(t, filepath.Join("templates", "service", "Cargo.toml"))

	if !strings.Contains(cargoTOML, `"catch-panic"`) {
		t.Errorf("templates/service/Cargo.toml must enable tower-http's catch-panic feature")
	}

	mainIdx := strings.Index(mainRS, "async fn main()")
	if mainIdx < 0 {
		t.Fatal("templates/service/src/main.rs missing async fn main()")
	}

	mainBody := mainRS[mainIdx:]
	serveCallIdx := strings.Index(mainBody, "serve(listener,")
	sigtermIdx := strings.Index(mainBody, `context("install SIGTERM handler")?`)
	if serveCallIdx < 0 || sigtermIdx < 0 || sigtermIdx > serveCallIdx {
		t.Errorf("SIGTERM handler must be registered in main() with .context(\"install SIGTERM handler\")? before serve()")
	}

	if !strings.Contains(mainRS, "std::future::pending::<()>().await;") {
		t.Errorf("ctrl_c registration error must await std::future::pending::<()>() instead of triggering clean shutdown")
	}

	for _, want := range []string{
		"StatusCode::GATEWAY_TIMEOUT",
		"DefaultBodyLimit::disable()",
		"RequestBodyLimitLayer::new(MAX_BODY_BYTES)",
		"CatchPanicLayer::new()",
		"EnvFilter::try_new",
		"invalid RUST_LOG",
	} {
		if !strings.Contains(mainRS, want) {
			t.Errorf("templates/service/src/main.rs missing %q", want)
		}
	}

	if strings.Contains(mainRS, "StatusCode::REQUEST_TIMEOUT") {
		t.Errorf("templates/service/src/main.rs must use StatusCode::GATEWAY_TIMEOUT (504), not REQUEST_TIMEOUT (408)")
	}
}

// TestServiceMainPassesAnalyzersAndOpengrep verifies the service starter triggers zero
// findings from both `cargo coding-kit` and Opengrep.
func TestServiceMainPassesAnalyzersAndOpengrep(t *testing.T) {
	t.Parallel()
	needTool(t, "cargo")
	needTool(t, "opengrep")

	starterDir, err := filepath.Abs(filepath.Join("templates", "service"))
	if err != nil {
		t.Fatal(err)
	}

	binDir := analyzerBinDir(t)
	out, err := runIn(t, starterDir, filepath.Join(binDir, "cargo-coding-kit"), "coding-kit", ".")
	if err != nil || strings.TrimSpace(out) != "" {
		t.Errorf("cargo-coding-kit reported findings on templates/service: %v\n%s", err, out)
	}

	config, err := filepath.Abs(filepath.Join("opengrep", "request-input.yaml"))
	if err != nil {
		t.Fatal(err)
	}

	if got := runOpengrep(t, starterDir, config); len(got) > 0 {
		t.Errorf("opengrep reported findings on templates/service: %v", got)
	}
}

// TestSqlxStubMatchesSqlx09 holds testdata/fixtures/stubs/sqlx to what sqlx 0.9 takes as a query's
// text (`sqlx-core` 0.9.1, `src/sql_str.rs`): a `&'static str`, or an AssertSqlSafe around a `&str` or
// an owned text. AssertSqlSafe is moved, and no reference to a String or to itself will do.
func TestSqlxStubMatchesSqlx09(t *testing.T) {
	t.Parallel()
	needTool(t, "cargo")

	good := filepath.Join(t.TempDir(), "good.rs")
	writeFile(t, good, `#![expect(clippy::disallowed_methods, reason = "each form of AssertSqlSafe has to compile")]

use std::borrow::Cow;
use std::sync::Arc;

pub fn static_query(name: &str) -> sqlx::Query {
    sqlx::query("DELETE FROM users WHERE name = $1").bind(name)
}

pub fn asserted_query(name: &str) -> sqlx::Query {
    let text = format!("SELECT id FROM users ORDER BY {name}");
    sqlx::query(sqlx::AssertSqlSafe(text))
}

pub fn asserted_str(text: &str) -> sqlx::Query {
    sqlx::query(sqlx::AssertSqlSafe(text))
}

pub fn asserted_box(text: Box<str>) -> sqlx::Query {
    sqlx::query(sqlx::AssertSqlSafe(text))
}

pub fn asserted_arc(text: Arc<str>) -> sqlx::Query {
    sqlx::query(sqlx::AssertSqlSafe(text))
}

pub fn asserted_shared_string(text: Arc<String>) -> sqlx::Query {
    sqlx::query(sqlx::AssertSqlSafe(text))
}

pub fn asserted_cow(text: Cow<'static, str>) -> sqlx::Query {
    sqlx::query(sqlx::AssertSqlSafe(text))
}

pub fn builder_query(name: &str) -> sqlx::Query {
    let mut qb = sqlx::QueryBuilder::new("SELECT id FROM users WHERE name = ");
    qb.push_bind(name);
    qb.build()
}
`)

	goodDir := buildFixtureWorkspace(t, "service", good, false)
	if findings, code, raw := runClippyJSON(t, goodDir, false); code != 0 || len(findings) > 0 {
		t.Errorf("valid sqlx 0.9 code failed to compile against stubs/sqlx (exit %d): %v\n%s", code, findings, raw)
	}

	for _, tc := range []struct{ name, body, want string }{
		{"a reference to a String", "sqlx::query(&text)", "SqlSafeStr"},
		{"an asserted reference to a String", "sqlx::query(sqlx::AssertSqlSafe(&text))", "SqlSafeStr"},
		{"a reference to an asserted text", "sqlx::query(&sqlx::AssertSqlSafe(text))", "SqlSafeStr"},
		{
			"an asserted text used twice",
			"let safe = sqlx::AssertSqlSafe(text.as_str());\n    drop(sqlx::query(safe));\n    sqlx::query(safe)",
			"use of moved value",
		},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			bad := filepath.Join(t.TempDir(), "bad.rs")
			writeFile(t, bad, fmt.Sprintf(`
pub fn dynamic(name: &str) -> sqlx::Query {
    let text = format!("DELETE FROM users WHERE name = '{name}'");
    %s
}
`, tc.body))

			_, code, raw := runClippyJSON(t, buildFixtureWorkspace(t, "service", bad, false), false)
			if code == 0 || !strings.Contains(raw, tc.want) {
				t.Errorf("want a compile error with %q (exit %d):\n%s", tc.want, code, raw)
			}
		})
	}
}
