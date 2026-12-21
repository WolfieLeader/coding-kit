package sql

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// migrationFixture is a goose migration of testdata/fixtures, the rules its
// "-- want:" line says it breaks, and the PostgreSQL major its
// "-- postgres:" line declares, or "" for the script's default.
type migrationFixture struct {
	name, path, content string
	want                []string
	postgres            string
}

func migrationFixtures(t *testing.T, kind string) []migrationFixture {
	t.Helper()

	files, err := filepath.Glob(filepath.Join("testdata", "fixtures", kind, "*.sql"))
	if err != nil || len(files) == 0 {
		t.Fatalf("no %s fixtures: %v", kind, err)
	}

	all := make([]migrationFixture, 0, len(files))

	for _, file := range files {
		data, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}

		f := migrationFixture{name: filepath.Base(file), path: file, content: string(data)}

		for line := range strings.Lines(f.content) {
			line = strings.TrimSpace(line)
			if want, ok := strings.CutPrefix(line, "-- want: "); ok {
				f.want = strings.Split(want, ", ")
			}

			if v, ok := strings.CutPrefix(line, "-- postgres: "); ok {
				if _, err := strconv.Atoi(v); err != nil {
					t.Fatalf("%s: %v", file, err)
				}

				f.postgres = v
			}
		}

		if kind == "flagged" && len(f.want) == 0 {
			t.Fatalf("%s has no -- want: line", file)
		}

		all = append(all, f)
	}

	return all
}

// finding reads one line the script prints: squawk's gcc report
// ("file:line:col: warning: rule text") or the script's own
// ("file:line: rule: text").
var finding = regexp.MustCompile(`^migrations/[^:]+:[0-9]+:(?:[0-9]+: [a-z]+:)? ([a-z0-9-]+)[: ]`)

// runScript runs scripts/check-migrations.sh on the files, as a consumer runs
// their copy, and returns the rules it reports. It fails the test when the
// script's exit status disagrees with its findings, or prints a line that is
// not a finding.
func runScript(t *testing.T, postgres string, files map[string]string) []string {
	t.Helper()

	script, err := filepath.Abs(filepath.Join("scripts", "check-migrations.sh"))
	if err != nil {
		t.Fatal(err)
	}

	dir := t.TempDir()
	if err := os.Mkdir(filepath.Join(dir, "migrations"), 0o700); err != nil {
		t.Fatal(err)
	}

	for name, content := range files {
		file := filepath.Join(dir, "migrations", name)
		if err := os.MkdirAll(filepath.Dir(file), 0o700); err != nil {
			t.Fatal(err)
		}

		if err := os.WriteFile(file, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	cmd := exec.CommandContext(t.Context(), "sh", script, "migrations")
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "SKIP_HISTORY_CHECK=1", "SQUAWK_REPORTER=gcc")
	if postgres != "" {
		cmd.Env = append(cmd.Env, "PG_VERSION="+postgres+".0")
	}

	out, err := cmd.CombinedOutput()

	var exit *exec.ExitError
	if err != nil && !errors.As(err, &exit) {
		t.Fatalf("check-migrations.sh: %v", err)
	}

	var rules []string

	for line := range strings.Lines(string(out)) {
		m := finding.FindStringSubmatch(line)
		if m == nil {
			t.Errorf("check-migrations.sh printed a line that is not a finding: %q", line)

			continue
		}

		rules = append(rules, m[1])
	}

	if failed := err != nil; failed != (len(rules) > 0) {
		t.Errorf("check-migrations.sh failed %v with findings %v", failed, rules)
	}

	slices.Sort(rules)

	return slices.Compact(rules)
}

func TestMigrationFixtures(t *testing.T) {
	t.Parallel()

	k := load(t)
	covered := map[string]bool{}

	for _, f := range migrationFixtures(t, "flagged") {
		got := runScript(t, f.postgres, map[string]string{f.name: f.content})
		want := slices.Sorted(slices.Values(f.want))

		if !slices.Equal(got, want) {
			t.Errorf("%s: broke %v, want %v", f.name, got, want)
		}

		for _, r := range got {
			covered[r] = true
		}
	}

	for _, f := range migrationFixtures(t, "clean") {
		if got := runScript(t, f.postgres, map[string]string{f.name: f.content}); len(got) > 0 {
			t.Errorf("%s: broke %v, want none", f.name, got)
		}
	}

	for _, r := range slices.Concat(Named(k.Rules, stateOn), migrationChecks) {
		if !covered[r] {
			t.Errorf("no flagged fixture breaks %s", r)
		}
	}

	for r := range covered {
		if !k.On(r) {
			t.Errorf("a fixture breaks %s, which no decision turns on", r)
		}
	}
}

// TestMigrationVersions holds goose's reading of a version: the number
// before the first underscore, so 001 and 1 are one version.
func TestMigrationVersions(t *testing.T) {
	t.Parallel()

	table := "-- +goose Up\nSET LOCAL lock_timeout = '1s';\nSET LOCAL statement_timeout = '5s';\nCREATE TABLE %s (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY);\n"
	got := runScript(t, "", map[string]string{
		"001_a.sql": fmt.Sprintf(table, "a"),
		"1_b.sql":   fmt.Sprintf(table, "b"),
		"002_c.sql": fmt.Sprintf(table, "c"),
	})

	if !slices.Equal(got, []string{"migration-version"}) {
		t.Errorf("broke %v, want [migration-version]", got)
	}

	if got := runScript(t, "", map[string]string{"001_a.sql": fmt.Sprintf(table, "a"), "002_c.sql": fmt.Sprintf(table, "c")}); len(got) > 0 {
		t.Errorf("distinct versions broke %v", got)
	}
}

// TestDrizzleMigrations holds that a Drizzle migration runs in one
// transaction: an index build that locks passes, since CONCURRENTLY cannot run
// there, and a statement PostgreSQL refuses in a transaction fails, whatever
// goose annotation the file holds.
func TestDrizzleMigrations(t *testing.T) {
	t.Parallel()

	const timeouts = "SET lock_timeout = '1s';\n--> statement-breakpoint\nSET statement_timeout = '5s';\n--> statement-breakpoint\n"

	for _, tt := range []struct {
		name, sql string
		want      []string
	}{
		{"locking index", "CREATE INDEX orders_at ON orders (at);\n", nil},
		{"locking drop", "DROP INDEX orders_at;\n", []string{"ban-drop-index"}},
		{"concurrent index", "CREATE INDEX CONCURRENTLY orders_at ON orders (at);\n", []string{"drizzle-transaction"}},
		{"goose annotation", "-- +goose NO TRANSACTION\nCREATE INDEX CONCURRENTLY orders_at ON orders (at);\n", []string{"drizzle-transaction"}},
		{"vacuum", "VACUUM orders;\n", []string{"drizzle-transaction"}},
	} {
		got := runScript(t, "", map[string]string{"20260101000000_orders/migration.sql": timeouts + tt.sql})
		if !slices.Equal(got, tt.want) {
			t.Errorf("%s: broke %v, want %v", tt.name, got, tt.want)
		}
	}
}

var migrationChecks = []string{"squawk-ignore", "no-down", "transaction", "no-transaction", "table-rewrite", "postgres-19", "set-expression", "view-security-invoker"}
