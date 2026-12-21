package sql

import (
	"cmp"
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

	out, err := execScript(t, postgres, files)

	var rules []string

	for line := range strings.Lines(out) {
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

// execScript runs scripts/check-migrations.sh on the files in a folder named
// migrations, with squawk's gcc report and no history check.
func execScript(t *testing.T, postgres string, files map[string]string) (string, error) {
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

	return string(out), err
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

// TestReportLines holds that squawk's findings and the script's own name the
// same 1-based line, the way editors read file:line:column: squawk v2.75.0's
// gcc report counts lines and columns from 0.
func TestReportLines(t *testing.T) {
	t.Parallel()

	out, _ := execScript(t, "", map[string]string{"001_a.sql": "-- +goose Up\nSET lock_timeout = '1s';\nSET statement_timeout = '5s';\nDROP INDEX a;\nVACUUM FULL a;\n"})
	for _, want := range []string{"migrations/001_a.sql:4:1: warning: ban-drop-index ", "migrations/001_a.sql:5: table-rewrite: "} {
		if !strings.Contains(out, want) {
			t.Errorf("no %q in:\n%s", want, out)
		}
	}
}

// TestViewSecurityInvoker holds that the check reads security_invoker's
// value as PostgreSQL 18 reads a boolean: any prefix of true, yes, false or
// no, on, of or off, 1 or 0, in any case and quoted or not (bool.c,
// parse_bool_with_len).
func TestViewSecurityInvoker(t *testing.T) {
	t.Parallel()

	const view = "-- +goose Up\nSET lock_timeout = '1s';\nSET statement_timeout = '5s';\nCREATE VIEW v WITH (security_invoker%s) AS SELECT 1;\n"

	for _, value := range []string{"", " = true", " = 'TRUE'", " = t", " = yes", " = y", " = on", " = 1"} {
		if got := runScript(t, "", map[string]string{"001_v.sql": fmt.Sprintf(view, value)}); len(got) > 0 {
			t.Errorf("security_invoker%s broke %v, want none", value, got)
		}
	}

	for _, value := range []string{" = false", " = 'False'", " = f", " = fal", " = no", " = n", " = off", " = of", " = 0"} {
		got := runScript(t, "", map[string]string{"001_v.sql": fmt.Sprintf(view, value)})
		if !slices.Equal(got, []string{"view-security-invoker"}) {
			t.Errorf("security_invoker%s broke %v, want view-security-invoker", value, got)
		}
	}
}

var migrationChecks = []string{"squawk-ignore", "no-down", "transaction", "no-transaction", "table-rewrite", "postgres-19", "set-expression", "view-security-invoker"}

// TestMigrationHistory runs the script the way CI runs it: in a repository
// whose origin/main holds the merged migrations, with the history check on.
func TestMigrationHistory(t *testing.T) {
	t.Parallel()

	script, err := filepath.Abs(filepath.Join("scripts", "check-migrations.sh"))
	if err != nil {
		t.Fatal(err)
	}

	table := "-- +goose Up\nSET lock_timeout = '1s';\nSET statement_timeout = '5s';\nCREATE TABLE %s (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY);\n"

	for _, tt := range []struct {
		name   string
		change func(t *testing.T, root string)
		cwd    string
		arg    string
		base   string
		env    string
		want   string // a line of the output when the script fails, "" when it passes
	}{
		{name: "unchanged"},
		{name: "edited", change: write("svc/migrations/9_b.sql", fmt.Sprintf(table, "edited")), want: "svc/migrations/9_b.sql: modified"},
		{name: "removed", change: remove("svc/migrations/9_b.sql"), want: "svc/migrations/9_b.sql: removed"},
		{name: "newer version", change: write("svc/migrations/10_c.sql", fmt.Sprintf(table, "c"))},
		{name: "older version", change: write("svc/migrations/7_a.sql", fmt.Sprintf(table, "a")), want: "svc/migrations/7_a.sql: sorts before or equal to svc/migrations/9_b.sql"},
		{name: "edited, from the service folder", change: write("svc/migrations/9_b.sql", fmt.Sprintf(table, "edited")), cwd: "svc", arg: "migrations", want: "svc/migrations/9_b.sql: modified"},
		{name: "no merge base", base: "orphan", want: "HEAD shares no history with orphan"},
		{name: "absolute folder", arg: "/svc/migrations"},
		{name: "linked folder", change: link("svc/linked", "migrations", "svc/migrations/10_v.sql", "-- +goose Up\nVACUUM b;\n"), arg: "svc/linked", want: "this statement cannot run in a transaction"},
		{name: "no migrations", change: mkdir("svc/empty"), arg: "svc/empty", want: "no .sql files under svc/empty"},
		{name: "edited, the repository root as the folder", change: write("svc/migrations/9_b.sql", fmt.Sprintf(table, "edited")), arg: ".", want: "svc/migrations/9_b.sql: modified"},
		{name: "edited, with CDPATH set", change: write("svc/migrations/9_b.sql", fmt.Sprintf(table, "edited")), env: "CDPATH=.:/nonexistent", want: "svc/migrations/9_b.sql: modified"},
		{name: "older than a migration main merged since", change: mainMovesOn("svc/migrations/20_m.sql", "svc/migrations/10_c.sql", fmt.Sprintf(table, "m")), want: "svc/migrations/10_c.sql: sorts before or equal to svc/migrations/20_m.sql"},
		{name: "the migration main merged since, on the branch too", change: mainMovesOn("svc/migrations/20_m.sql", "svc/migrations/20_m.sql", fmt.Sprintf(table, "m"))},
		{name: "linked folder outside the repository", change: outside("svc/out", "1_x.sql", fmt.Sprintf(table, "x")), arg: "svc/out", want: "svc/out is outside the repository"},
	} {
		root := historyRepo(t, fmt.Sprintf(table, "a"), fmt.Sprintf(table, "b"))
		if tt.change != nil {
			tt.change(t, root)
		}

		arg := cmp.Or(tt.arg, "svc/migrations")
		if strings.HasPrefix(arg, "/") {
			arg = root + arg
		}

		cmd := exec.CommandContext(t.Context(), "sh", script, arg)
		cmd.Dir = filepath.Join(root, tt.cwd)
		cmd.Env = append(os.Environ(), "BASE_REF="+cmp.Or(tt.base, "origin/main"), "SQUAWK_REPORTER=gcc")
		if tt.env != "" {
			cmd.Env = append(cmd.Env, tt.env)
		}
		out, err := cmd.CombinedOutput()

		if (err != nil) != (tt.want != "") || !strings.Contains(string(out), tt.want) {
			t.Errorf("%s: got %v, want %q:\n%s", tt.name, err, tt.want, out)
		}
	}
}

// historyRepo makes a repository whose origin/main holds two merged
// migrations, svc/migrations/8_a.sql and 9_b.sql, and a ref "orphan" to a
// commit that shares no history with it.
func historyRepo(t *testing.T, a, b string) string {
	t.Helper()

	root := t.TempDir()
	write("svc/migrations/8_a.sql", a)(t, root)
	write("svc/migrations/9_b.sql", b)(t, root)
	git(t, root, "init", "-q", "-b", "main")
	git(t, root, "add", ".")
	git(t, root, "commit", "-q", "-m", "merged")
	git(t, root, "update-ref", "refs/remotes/origin/main", "HEAD")
	orphan := git(t, root, "commit-tree", "HEAD^{tree}", "-m", "orphan")
	git(t, root, "update-ref", "refs/heads/orphan", orphan)

	return root
}

func git(t *testing.T, dir string, args ...string) string {
	t.Helper()

	cmd := exec.CommandContext(t.Context(), "git", args...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "GIT_CONFIG_GLOBAL=/dev/null", "GIT_CONFIG_NOSYSTEM=1",
		"GIT_AUTHOR_NAME=test", "GIT_AUTHOR_EMAIL=test@example.com", "GIT_COMMITTER_NAME=test", "GIT_COMMITTER_EMAIL=test@example.com")

	out, err := cmd.Output()
	if err != nil {
		t.Fatalf("git %v: %v", args, err)
	}

	return strings.TrimSpace(string(out))
}

func write(name, content string) func(*testing.T, string) {
	return func(t *testing.T, root string) {
		t.Helper()

		file := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(file), 0o700); err != nil {
			t.Fatal(err)
		}

		if err := os.WriteFile(file, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
}

func remove(name string) func(*testing.T, string) {
	return func(t *testing.T, root string) {
		t.Helper()

		if err := os.Remove(filepath.Join(root, name)); err != nil {
			t.Fatal(err)
		}
	}
}

func mkdir(name string) func(*testing.T, string) {
	return func(t *testing.T, root string) {
		t.Helper()

		if err := os.MkdirAll(filepath.Join(root, name), 0o700); err != nil {
			t.Fatal(err)
		}
	}
}

// mainMovesOn merges merged into origin/main after the branch point, and adds
// file, a new migration, to the branch.
func mainMovesOn(merged, file, content string) func(*testing.T, string) {
	return func(t *testing.T, root string) {
		t.Helper()

		write(merged, content)(t, root)
		git(t, root, "add", ".")
		git(t, root, "commit", "-q", "-m", "main")
		git(t, root, "update-ref", "refs/remotes/origin/main", "HEAD")
		git(t, root, "reset", "-q", "--hard", "HEAD~1")
		write(file, content)(t, root)
	}
}

// outside makes name a symbolic link to a folder outside the repository that
// holds file.
func outside(name, file, content string) func(*testing.T, string) {
	return func(t *testing.T, root string) {
		t.Helper()

		dir := t.TempDir()
		write(file, content)(t, dir)

		if err := os.Symlink(dir, filepath.Join(root, name)); err != nil {
			t.Fatal(err)
		}
	}
}

// link adds file and makes name a symbolic link to target, a folder beside it.
func link(name, target, file, content string) func(*testing.T, string) {
	return func(t *testing.T, root string) {
		t.Helper()

		write(file, content)(t, root)

		if err := os.Symlink(target, filepath.Join(root, name)); err != nil {
			t.Fatal(err)
		}
	}
}
