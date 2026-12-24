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
		{"index of a schema", "REINDEX SCHEMA public;\n", []string{"drizzle-transaction"}},
	} {
		got := runScript(t, "", map[string]string{"20260101000000_orders/migration.sql": timeouts + tt.sql})
		if !slices.Equal(got, tt.want) {
			t.Errorf("%s: broke %v, want %v", tt.name, got, tt.want)
		}
	}
}

// TestRowsInBlocks holds that all-rows reads a statement in a DO block where
// PL/pgSQL puts one: in a loop, behind a label or with its result kept.
func TestRowsInBlocks(t *testing.T) {
	t.Parallel()

	for _, tt := range []struct {
		name, sql string
		want      []string
	}{
		{"every row", "DO $$ BEGIN DELETE FROM orders; END $$;\n", []string{"all-rows"}},
		{"every row in a WITH in a block", "DO $$ BEGIN WITH gone AS (DELETE FROM orders RETURNING id) INSERT INTO old SELECT id FROM gone WHERE id > 1; END $$;\n", []string{"all-rows"}},
		{"every row in a counted WITH", "DO $$ DECLARE n int; BEGIN WITH gone AS (DELETE FROM orders RETURNING id) SELECT count(*) INTO n FROM gone; END $$;\n", []string{"all-rows"}},
		{"every row in a loop over them", "DO $$ DECLARE r record; BEGIN FOR r IN UPDATE orders SET at = now() RETURNING id LOOP NULL; END LOOP; END $$;\n", []string{"all-rows"}},
		{"every row after a label", "DO $$ BEGIN <<all>> DELETE FROM orders; END $$;\n", []string{"all-rows"}},
		{"every row in an escaped block", `DO E'BEGIN\nDELETE FROM orders; RAISE NOTICE \'done\'; END';` + "\n", []string{"all-rows"}},
		{"some rows in a block with a doubled quote", "DO 'BEGIN DELETE FROM orders WHERE a = ''it''''s'' OR b = ''''; END';\n", nil},
		{"every row in an escaped block after a text that ends in a backslash", `DO E'DECLARE x text; BEGIN x := ''C:\\''; DELETE FROM orders; END';` + "\n", []string{"all-rows"}},
		{"some rows in an escaped block with a doubled quote", `DO E'BEGIN DELETE FROM orders WHERE a = \'it\'\'s\' OR b = \'\'; END';` + "\n", nil},
		{"a merge in a block", "DO $$ BEGIN MERGE INTO orders USING old ON orders.id = old.id WHEN MATCHED THEN DELETE WHEN NOT MATCHED THEN DO NOTHING; END $$;\n", nil},
		{"some rows into a table of the block", "DO $$ BEGIN CREATE TEMP TABLE gone ON COMMIT DROP AS WITH x AS (DELETE FROM orders WHERE id = 1 RETURNING id) SELECT id FROM x; END $$;\n", nil},
		{"some rows in a loop over them", "DO $$ DECLARE r record; BEGIN FOR r IN DELETE FROM orders WHERE id = 1 RETURNING id LOOP DELETE FROM old WHERE id = r.id; END LOOP; END $$;\n", nil},
		{"some rows of a WITH, kept", "DO $$ DECLARE n int; BEGIN WITH gone AS (DELETE FROM orders WHERE id = 1 RETURNING id) INSERT INTO old SELECT id FROM gone RETURNING id INTO n; END $$;\n", nil},
	} {
		got := runScript(t, "", map[string]string{"001_a.sql": "-- +goose Up\nSET LOCAL lock_timeout = '1s';\nSET LOCAL statement_timeout = '5s';\n" + tt.sql})
		if !slices.Equal(got, tt.want) {
			t.Errorf("%s: broke %v, want %v", tt.name, got, tt.want)
		}
	}
}

// TestReportLines holds that squawk's findings and the script's own name the
// same 1-based line, the way editors read file:line:column: squawk v2.77.0's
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

	// ALTER TABLE sets a view's options too, and a view may have any name.
	for sql, want := range map[string][]string{
		"ALTER TABLE v SET (security_invoker = false)":                  {"view-security-invoker"},
		"ALTER TABLE v RESET (security_invoker)":                        {"view-security-invoker"},
		"CREATE VIEW security_invoker AS SELECT 1":                      {"view-security-invoker"},
		"ALTER TABLE v SET (security_invoker = true)":                   nil,
		"ALTER TABLE t SET (fillfactor = 70)":                           nil,
		"ALTER TABLE t ALTER COLUMN security_invoker SET DEFAULT false": nil,
	} {
		got := runScript(t, "", map[string]string{"001_v.sql": "-- +goose Up\nSET lock_timeout = '1s';\nSET statement_timeout = '5s';\n" + sql + ";\n"})
		if !slices.Equal(got, want) {
			t.Errorf("%s broke %v, want %v", sql, got, want)
		}
	}
}

// TestDoBlock holds that a statement inside a DO block is checked like one
// outside it, on its own line.
func TestDoBlock(t *testing.T) {
	t.Parallel()

	const up = "-- +goose Up\nSET LOCAL lock_timeout = '1s';\nSET LOCAL statement_timeout = '5s';\n"

	for _, tt := range []struct {
		name, sql string
		want      []string
	}{
		{
			"behind a condition",
			"DO $$\nBEGIN\n  IF EXISTS (SELECT FROM pg_class WHERE relname = 'orders; THEN') THEN\n    -- keep; the rest\n    DROP POLICY own ON orders;\n" +
				"    ALTER TABLE orders DISABLE ROW LEVEL SECURITY;\n  END IF;\nEND\n$$;\n",
			[]string{"ban-alter-row-level-security", "ban-drop-policy"},
		},
		{"after ELSE, in a loop, with a tag", "DO LANGUAGE plpgsql $do$ BEGIN IF true THEN NULL; ELSE LOOP TRUNCATE a CASCADE; EXIT; END LOOP; END IF; END $do$;\n", []string{"ban-truncate-cascade"}},
		{"in a quoted body", "DO 'BEGIN DROP TABLE orders; RAISE NOTICE ''gone''; END';\n", []string{"ban-drop-table"}},
		{"a view", "DO $$ BEGIN CREATE VIEW v AS SELECT 1; END $$;\n", []string{"view-security-invoker"}},
		{"the second block", "DO $$ BEGIN PERFORM 1; END $$;\nDO $$ BEGIN DROP SCHEMA shop; END $$;\n", []string{"ban-drop-schema"}},
		{"a role that may be there", "DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app') THEN CREATE ROLE app NOLOGIN; END IF; END $$;\n", nil},
		{"a type that may be there", "DO $$ BEGIN CREATE TYPE status AS ENUM ('open', 'paid'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;\n", nil},
		{"words that are no statement", "DO $$ BEGIN RAISE NOTICE 'x; DROP TABLE a;'; /* DROP TABLE b; */ PERFORM CASE WHEN true THEN 1 ELSE 2 END; END $$;\n", nil},
	} {
		if got := runScript(t, "", map[string]string{"001_do.sql": up + tt.sql}); !slices.Equal(got, tt.want) {
			t.Errorf("%s: broke %v, want %v", tt.name, got, tt.want)
		}
	}

	out, _ := execScript(t, "", map[string]string{"001_do.sql": up + "DO $$\nBEGIN\n  DROP TABLE a;\n  CREATE VIEW v AS SELECT 1;\nEND $$;\n"})
	for _, want := range []string{"migrations/001_do.sql:6:3: warning: ban-drop-table ", "migrations/001_do.sql:7: view-security-invoker: "} {
		if !strings.Contains(out, want) {
			t.Errorf("no %q in:\n%s", want, out)
		}
	}

	// A DO block still counts as a statement of a NO TRANSACTION file.
	alone := "-- +goose NO TRANSACTION\n-- +goose Up\nSET lock_timeout = '1s';\nSET statement_timeout = '5s';\nVACUUM a;\nDO $$ BEGIN PERFORM 1; END $$;\n"
	if got := runScript(t, "", map[string]string{"001_do.sql": alone}); !slices.Equal(got, []string{"no-transaction"}) {
		t.Errorf("a DO block beside VACUUM broke %v, want [no-transaction]", got)
	}
}

// TestCreatedHere holds that row level security and REVOKE pass on an object
// the same file creates, which no client uses yet, and on no other.
func TestCreatedHere(t *testing.T) {
	t.Parallel()

	const (
		up    = "-- +goose Up\nSET LOCAL lock_timeout = '1s';\nSET LOCAL statement_timeout = '5s';\n"
		table = "CREATE TABLE shop.\"orders\" (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY);\n"
		purge = "FUNCTION purge() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$ DELETE FROM shop.sessions WHERE ended $$;\n"
	)

	rls, revoke := []string{"ban-alter-row-level-security"}, []string{"ban-revoke"}

	for _, tt := range []struct {
		name, sql string
		want      []string
	}{
		{
			"a table with its row level security",
			table + "ALTER TABLE shop.orders ENABLE ROW LEVEL SECURITY, FORCE ROW LEVEL SECURITY;\nCREATE POLICY own ON shop.orders USING (id = 1);\nREVOKE ALL ON shop.orders FROM PUBLIC;\n",
			nil,
		},
		{"a function only some may call", "CREATE " + purge + "REVOKE ALL ON FUNCTION purge() FROM PUBLIC;\nGRANT EXECUTE ON FUNCTION purge() TO app;\n", nil},
		{"a schema", "CREATE SCHEMA shop;\nREVOKE ALL ON SCHEMA shop FROM PUBLIC;\n", nil},
		{"another table", table + "ALTER TABLE shop.users ENABLE ROW LEVEL SECURITY;\n", rls},
		{"turned off again", table + "ALTER TABLE shop.orders DISABLE ROW LEVEL SECURITY;\n", rls},
		{"a table that may be there", strings.Replace(table, "TABLE", "TABLE IF NOT EXISTS", 1) + "ALTER TABLE shop.orders ENABLE ROW LEVEL SECURITY;\n", rls},
		{"a table made after", "ALTER TABLE shop.orders ENABLE ROW LEVEL SECURITY;\n" + table, rls},
		{"a policy with the name of a table", "CREATE POLICY orders ON orders USING (true);\nALTER TABLE orders ENABLE ROW LEVEL SECURITY;\n", rls},
		{"one of two tables", table + "REVOKE ALL ON shop.orders, shop.users FROM PUBLIC;\n", revoke},
		{"a function that is replaced", "CREATE OR REPLACE " + purge + "REVOKE ALL ON FUNCTION purge() FROM PUBLIC;\n", revoke},
		{"a role", "CREATE SCHEMA shop;\nREVOKE shop FROM app;\n", revoke},
	} {
		if got := runScript(t, "", map[string]string{"001_new.sql": up + tt.sql}); !slices.Equal(got, tt.want) {
			t.Errorf("%s: broke %v, want %v", tt.name, got, tt.want)
		}
	}
}

var migrationChecks = []string{"squawk-ignore", "no-down", "transaction", "no-transaction", "table-rewrite", "postgres-19", "set-expression", "view-security-invoker", "all-rows"}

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
