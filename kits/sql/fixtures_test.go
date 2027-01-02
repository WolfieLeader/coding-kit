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
	"time"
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
func runScript(t *testing.T, postgres string, files map[string]string, args ...string) []string {
	t.Helper()

	out, err := execScript(t, postgres, files, args...)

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
func execScript(t *testing.T, postgres string, files map[string]string, args ...string) (string, error) {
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

	cmd := exec.CommandContext(t.Context(), "sh", slices.Concat([]string{script}, args, []string{"migrations"})...)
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
// goose annotation the file holds. The mark on its first line takes it out.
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
		{"marked concurrent index", "-- coding-kit: no-transaction\n" + timeouts + "CREATE INDEX CONCURRENTLY orders_at ON orders (at);\n", nil},
		{"marked concurrent index, the other name", "-- squawk: no-transaction\r\n" + timeouts + "CREATE INDEX CONCURRENTLY orders_at ON orders (at);\n", nil},
		{"marked locking index", "-- coding-kit: no-transaction\n" + timeouts + "CREATE INDEX orders_at ON orders (at);\n", []string{"no-transaction", "require-concurrent-index-creation"}},
		{"marked, with two statements", "-- coding-kit: no-transaction\n" + timeouts + "CREATE INDEX CONCURRENTLY a ON orders (at);\nCREATE INDEX CONCURRENTLY b ON orders (id);\n", []string{"no-transaction"}},
		{"marked after the first line", timeouts + "-- coding-kit: no-transaction\nCREATE INDEX CONCURRENTLY orders_at ON orders (at);\n", []string{"drizzle-transaction"}},
		{"a comment that names the mark", "-- not coding-kit: no-transaction\n" + timeouts + "CREATE INDEX CONCURRENTLY orders_at ON orders (at);\n", []string{"drizzle-transaction"}},
	} {
		if !strings.Contains(tt.sql, timeouts) {
			tt.sql = timeouts + tt.sql
		}

		got := runScript(t, "", map[string]string{"20260101000000_orders/migration.sql": tt.sql})
		if !slices.Equal(got, tt.want) {
			t.Errorf("%s: broke %v, want %v", tt.name, got, tt.want)
		}
	}
}

// TestDrizzleJournal holds that a folder of Drizzle 0.x, flat files beside
// meta/_journal.json, runs as the folders of 1.0 do: in one transaction
// (drizzle-orm/pg-core/dialect.js at 0.45.4).
func TestDrizzleJournal(t *testing.T) {
	t.Parallel()

	const timeouts = "SET lock_timeout = '1s';\n--> statement-breakpoint\nSET statement_timeout = '5s';\n--> statement-breakpoint\n"

	for sql, want := range map[string][]string{
		"CREATE INDEX orders_at ON orders (at);\n":              nil,
		"CREATE INDEX CONCURRENTLY orders_at ON orders (at);\n": {"drizzle-transaction"},
	} {
		got := runScript(t, "", map[string]string{"0001_orders.sql": timeouts + sql, "meta/_journal.json": "{}"})
		if !slices.Equal(got, want) {
			t.Errorf("%s: broke %v, want %v", sql, got, want)
		}
	}

	// goose refuses a file with no annotation, so one that has it is goose's, whatever lies beside it.
	goose := "-- +goose Up\n-- +goose NO TRANSACTION\nCREATE INDEX CONCURRENTLY orders_at ON orders (at);\n"
	if got := runScript(t, "", map[string]string{"0001_orders.sql": goose, "meta/_journal.json": "{}"}); got != nil {
		t.Errorf("a goose file beside a journal: broke %v", got)
	}
}

// TestValidateUnderLock holds that validate-under-lock reads a transaction as
// the migrator runs it: all that BASE_REF does not have yet for Drizzle, one
// file for goose. VALIDATE CONSTRAINT scans its table, so a lock that the
// transaction took before it makes every write wait, and mostly every read.
func TestValidateUnderLock(t *testing.T) {
	t.Parallel()

	const (
		timeouts = "SET lock_timeout = '1s';\n--> statement-breakpoint\nSET statement_timeout = '5s';\n--> statement-breakpoint\n"
		add      = timeouts + "ALTER TABLE orders ADD CONSTRAINT total_chk CHECK (total > 0) NOT VALID;\n"
		validate = timeouts + "ALTER TABLE \"public\".\"orders\" VALIDATE CONSTRAINT total_chk;\n"
		users    = timeouts + "CREATE TABLE users (id bigint PRIMARY KEY);\n"
		check    = timeouts + "ALTER TABLE users ADD COLUMN n bigint CHECK (n > 0);\n"
		one      = "db/20260301000000_one/migration.sql"
		two      = "db/20260302000000_two/migration.sql"
		three    = "db/20260303000000_three/migration.sql"
		found    = two + ":5: validate-under-lock: " + one + ":5 locks "
	)

	for _, tt := range []struct {
		name        string
		merged, new map[string]string
		gone        string // a merged file that the branch removes
		env         string
		want        string // the start of the finding, "" when the script passes
	}{
		{name: "both new", new: map[string]string{one: add, two: validate}, want: found + "orders, and"},
		{name: "the first one merged", merged: map[string]string{one: add}, new: map[string]string{two: validate}},
		{name: "both merged", merged: map[string]string{one: add, two: validate}},
		{name: "both new, goose", new: map[string]string{"db/20260301000000_add.sql": "-- +goose Up\n" + add, "db/20260302000000_validate.sql": "-- +goose Up\n" + validate}},
		{name: "both new, a folder of Drizzle 0.x", new: map[string]string{"db/meta/_journal.json": "{}", "db/20260301000000_add.sql": add, "db/20260302000000_validate.sql": validate}, want: "db/20260302000000_validate.sql:5: validate-under-lock: db/20260301000000_add.sql:5 locks orders, and"},
		{name: "a constraint added in a block", new: map[string]string{one: timeouts + "DO $$ BEGIN\nALTER TABLE orders ADD CONSTRAINT total_chk CHECK (total > 0) NOT VALID;\nEND $$;\n", two: validate}, want: two + ":5: validate-under-lock: " + one + ":6 locks orders, and"},
		{name: "a foreign key", new: map[string]string{one: timeouts + "ALTER TABLE lines ADD CONSTRAINT order_fk FOREIGN KEY (order_id) REFERENCES orders (id) NOT VALID;\n", two: timeouts + "ALTER TABLE lines VALIDATE CONSTRAINT order_fk;\n"}, want: found + "lines, and"},
		{name: "another table locked", merged: map[string]string{one: add}, new: map[string]string{two: timeouts + "ALTER TABLE users ADD COLUMN note text;\n", three: validate}, want: three + ":5: validate-under-lock: " + two + ":5 locks users, and"},
		{name: "a table that a new one refers to", new: map[string]string{one: timeouts + "CREATE TABLE notes (id bigint PRIMARY KEY, user_id bigint REFERENCES users (id));\n", two: validate}, want: found + "users, and"},
		{name: "an index built", new: map[string]string{one: timeouts + "CREATE INDEX users_at ON users (at);\n", two: validate}, want: found + "users, and"},
		{name: "validated first", new: map[string]string{one: validate, two: timeouts + "ALTER TABLE orders ADD COLUMN note text;\n"}},
		{name: "validated twice", new: map[string]string{one: validate, two: timeouts + "ALTER TABLE lines VALIDATE CONSTRAINT order_fk;\n"}},
		{name: "new tables alone", new: map[string]string{one: timeouts + "CREATE TABLE notes (id bigint PRIMARY KEY);\nCREATE INDEX notes_id ON notes (id);\nALTER TABLE notes ADD COLUMN at timestamptz;\n", two: validate}},
		{name: "the constraint of a new table", new: map[string]string{one: timeouts + "CREATE TABLE notes (id bigint PRIMARY KEY);\nALTER TABLE users ADD COLUMN note text;\n", two: timeouts + "ALTER TABLE notes ADD CONSTRAINT id_chk CHECK (id > 0) NOT VALID;\n", three: timeouts + "ALTER TABLE notes VALIDATE CONSTRAINT id_chk;\n"}},
		{name: "a lock that lets others write", new: map[string]string{one: timeouts + "ALTER TABLE orders SET (fillfactor = 70), ALTER COLUMN total SET STATISTICS 500;\n", two: validate}},
		{name: "a lock that a COMMIT let go", merged: map[string]string{one: add}, new: map[string]string{two: timeouts + "ALTER TABLE users ADD COLUMN note text;\nCOMMIT;\nALTER TABLE orders VALIDATE CONSTRAINT total_chk;\n"}, want: two + ":6:1: warning: transaction-nesting"},
		{name: "a file that no transaction can run", merged: map[string]string{one: add}, new: map[string]string{two: timeouts + "DROP POLICY old ON users;\nCREATE INDEX CONCURRENTLY orders_at ON orders (at);\nALTER TABLE orders VALIDATE CONSTRAINT total_chk;\n", "allowed.txt": two + " | ban-drop-policy | DROP POLICY old ON users\n"}, env: "MIGRATION_EXCEPTIONS_FILE=allowed.txt", want: two + ":6: drizzle-transaction"},
		{name: "two folders", new: map[string]string{one: add, "db/other/20260302000000_two/migration.sql": validate}},
		{name: "an exception", new: map[string]string{one: add, two: validate, "allowed.txt": two + " | validate-under-lock | ALTER TABLE \"public\".\"orders\" VALIDATE CONSTRAINT total_chk\n"}, env: "MIGRATION_EXCEPTIONS_FILE=allowed.txt"},
		{name: "an exception that did its work", merged: map[string]string{one: add, two: validate, "allowed.txt": two + " | validate-under-lock | ALTER TABLE \"public\".\"orders\" VALIDATE CONSTRAINT total_chk\n"}, env: "MIGRATION_EXCEPTIONS_FILE=allowed.txt"},
		{name: "an exception for no migration", new: map[string]string{one: add, "allowed.txt": three + " | validate-under-lock | ALTER TABLE orders VALIDATE CONSTRAINT total_chk\n"}, env: "MIGRATION_EXCEPTIONS_FILE=allowed.txt", want: "allowed.txt:1: this exception names no finding"},
		{name: "an exception for another statement of a merged one", merged: map[string]string{one: add, two: validate, "allowed.txt": two + " | validate-under-lock | ALTER TABLE orders VALIDATE CONSTRAINT id_chk\n"}, env: "MIGRATION_EXCEPTIONS_FILE=allowed.txt", want: "allowed.txt:1: this exception names no finding"},
		{name: "an exception that a new one doesn't need", new: map[string]string{two: validate, "allowed.txt": two + " | validate-under-lock | ALTER TABLE \"public\".\"orders\" VALIDATE CONSTRAINT total_chk\n"}, env: "MIGRATION_EXCEPTIONS_FILE=allowed.txt", want: "allowed.txt:1: this exception names no finding"},
		{name: "a baseline and one after it", merged: map[string]string{one: users}, gone: one, new: map[string]string{two: users, three: timeouts + "ALTER TABLE users ADD COLUMN note text;\nALTER TABLE orders VALIDATE CONSTRAINT total_chk;\n"}, env: "ALLOW_BASELINE_FOLD=1", want: three + ":6: validate-under-lock: " + three + ":5 locks users, and"},
		{name: "a CHECK on a table of the same deploy", new: map[string]string{one: users, two: check}},
		{name: "a CHECK on a table of the same deploy, goose", new: map[string]string{"db/20260301000000_users.sql": "-- +goose Up\n" + users, "db/20260302000000_check.sql": "-- +goose Up\n" + check}},
		{name: "a CHECK on a table that is merged", merged: map[string]string{one: users}, new: map[string]string{two: check}, want: two + ":5: locks-whole-table"},
		{name: "a CHECK that is merged", merged: map[string]string{one: users, two: check}},
		{name: "a CHECK that is merged, and its exception", merged: map[string]string{one: users, two: check, "allowed.txt": two + " | locks-whole-table | ALTER TABLE users ADD COLUMN n bigint CHECK (n > 0)\n"}, env: "MIGRATION_EXCEPTIONS_FILE=allowed.txt"},
		{name: "a CHECK after a baseline", merged: map[string]string{one: users}, gone: one, new: map[string]string{two: users, three: check}, env: "ALLOW_BASELINE_FOLD=1", want: three + ":5: locks-whole-table"},
		{name: "no history to tell what is new", new: map[string]string{one: add, two: validate}, env: "SKIP_HISTORY_CHECK=1"},
		{name: "one file, no history", new: map[string]string{one: timeouts + "ALTER TABLE users ADD COLUMN note text;\n" + strings.TrimPrefix(validate, timeouts)}, env: "SKIP_HISTORY_CHECK=1", want: one + ":6: validate-under-lock: " + one + ":5 locks users, and"},
	} {
		root := historyRepo(t, "", "")
		for name, content := range tt.merged {
			write(name, content)(t, root)
		}

		write("db/20260101000000_empty/migration.sql", "")(t, root)
		git(t, root, "add", ".")
		git(t, root, "commit", "-q", "-m", "merged")
		git(t, root, "update-ref", "refs/remotes/origin/main", "HEAD")

		if tt.gone != "" {
			all(remove(tt.gone), remove("db/20260101000000_empty/migration.sql"))(t, root)
		}

		for name, content := range tt.new {
			write(name, content)(t, root)
		}

		out, err := scriptIn(t, root, []string{"BASE_REF=origin/main", "SQUAWK_REPORTER=gcc", tt.env}, "db")
		if (err != nil) != (tt.want != "") || !strings.HasPrefix(out, tt.want) || strings.Count(out, "\n") > 1 {
			t.Errorf("%s: got %v, want %q:\n%s", tt.name, err, tt.want, out)
		}
	}
}

// TestLocksBeforeValidate holds which statements take a lock that others wait
// for, as pg_locks shows on PostgreSQL 18, before a VALIDATE CONSTRAINT.
func TestLocksBeforeValidate(t *testing.T) {
	t.Parallel()

	under := []string{"validate-under-lock"}

	for sql, want := range map[string][]string{
		"CREATE OR REPLACE VIEW order_list WITH (security_invoker = true) AS SELECT 1":                                                                    under,
		"CREATE VIEW order_list WITH (security_invoker = true) AS SELECT 1":                                                                               nil,
		"CREATE VIEW order_list WITH (security_invoker = true) AS SELECT 1; CREATE OR REPLACE VIEW order_list WITH (security_invoker = true) AS SELECT 2": nil,
		"REINDEX TABLE users":             {"require-concurrent-reindex", "validate-under-lock"},
		"REINDEX (VERBOSE) INDEX users_x": {"require-concurrent-reindex", "validate-under-lock"},
		"ALTER TABLE events ATTACH PARTITION events_1 FOR VALUES FROM (1) TO (2)":                                                        under,
		"CREATE TABLE events_1 (id bigint); ALTER TABLE events ATTACH PARTITION events_1 FOR VALUES FROM (1) TO (2)":                     nil,
		"ALTER SEQUENCE order_number OWNED BY orders.number":                                                                             under,
		"ALTER SEQUENCE order_number SET LOGGED":                                                                                         under,
		"CREATE SEQUENCE order_number; ALTER SEQUENCE order_number OWNED BY orders.number":                                               nil,
		"CREATE TABLE IF NOT EXISTS users (id bigint PRIMARY KEY)":                                                                       nil,
		"CREATE TABLE IF NOT EXISTS users (id bigint PRIMARY KEY); ALTER TABLE users ADD COLUMN note text":                               under,
		"DO $$ BEGIN IF true THEN CREATE TABLE users (id bigint PRIMARY KEY); END IF; END $$; ALTER TABLE users ADD COLUMN note text":    under,
		"CREATE TEMP TABLE users (id bigint); ALTER TABLE users ADD COLUMN note text":                                                    nil,
		"CREATE TEMP TABLE users (id bigint); ALTER TABLE public.users ADD COLUMN note text":                                             under,
		"CREATE TABLE users (id bigint PRIMARY KEY); CREATE TEMP TABLE users (id bigint); ALTER TABLE public.users ADD COLUMN note text": nil,
		// squawk takes the table for a new one, and reports no VALIDATE in the same file.
		"CREATE TABLE IF NOT EXISTS orders (id bigint PRIMARY KEY); ALTER TABLE orders ADD CONSTRAINT total_chk CHECK (total > 0) NOT VALID": under,
	} {
		file := "-- +goose Up\nSET LOCAL lock_timeout = '1s';\nSET LOCAL statement_timeout = '5s';\n" + sql + ";\nALTER TABLE orders VALIDATE CONSTRAINT total_chk;\n"
		if got := runScript(t, "", map[string]string{"001_a.sql": file}); !slices.Equal(got, want) {
			t.Errorf("%s: broke %v, want %v", sql, got, want)
		}
	}
}

// TestEmptyMigration holds that an empty file has no finding, and gives the
// shell nothing to complain about: runScript fails on any other line.
func TestEmptyMigration(t *testing.T) {
	t.Parallel()

	for _, name := range []string{"20260101000000_empty/migration.sql", "001_empty.sql"} {
		if got := runScript(t, "", map[string]string{name: ""}); len(got) > 0 {
			t.Errorf("%s: broke %v, want none", name, got)
		}
	}
}

// TestLockModes holds that locks-whole-table reports a lock that writers wait
// for, and passes one they don't: the modes that conflict with ROW EXCLUSIVE,
// which every INSERT, UPDATE and DELETE takes (PostgreSQL 18 docs, 13.3.1).
func TestLockModes(t *testing.T) {
	t.Parallel()

	blocks := []string{"locks-whole-table"}

	for sql, want := range map[string][]string{
		"LOCK orders":                                                         blocks,
		"LOCK TABLE orders NOWAIT":                                            blocks,
		"LOCK TABLE orders IN SHARE MODE":                                     blocks,
		"LOCK TABLE orders IN SHARE ROW EXCLUSIVE MODE":                       blocks,
		"LOCK TABLE orders IN EXCLUSIVE MODE":                                 blocks,
		"LOCK TABLE orders IN ACCESS EXCLUSIVE MODE":                          blocks,
		"LOCK TABLE orders IN ACCESS SHARE MODE":                              nil,
		"LOCK TABLE orders IN ROW SHARE MODE":                                 nil,
		"LOCK TABLE orders IN ROW EXCLUSIVE MODE":                             nil,
		"LOCK TABLE ONLY orders, carts IN SHARE UPDATE EXCLUSIVE MODE NOWAIT": nil,
		"LOCK TABLE a IN ROW SHARE MODE; LOCK TABLE b":                        blocks,
		// Each scans the table, or writes it again, under ACCESS EXCLUSIVE.
		"ALTER TABLE orders ADD COLUMN n bigint CHECK (n > 0)":                                                            blocks,
		"ALTER TABLE orders ADD COLUMN a text, ADD COLUMN n bigint NOT NULL DEFAULT 1 CONSTRAINT n_chk CHECK (n > 0)":     blocks,
		"ALTER TABLE orders ADD CONSTRAINT no_overlap EXCLUDE USING gist (span WITH &&)":                                  blocks,
		"ALTER TABLE orders SET ACCESS METHOD columnar":                                                                   blocks,
		"ALTER TABLE orders ADD COLUMN n bigint CHECK (n > 0) NOT ENFORCED":                                               nil,
		"ALTER TABLE orders ADD COLUMN n bigint; ALTER TABLE orders ADD CONSTRAINT n_chk CHECK (n > 0) NOT VALID":         nil,
		"CREATE TABLE notes (id bigint PRIMARY KEY); ALTER TABLE public.notes ADD COLUMN n bigint CHECK (n > 0)":          nil,
		"CREATE TEMP TABLE notes (id bigint); ALTER TABLE notes ADD COLUMN n bigint CHECK (n > 0)":                        nil,
		"CREATE TEMP TABLE orders (id bigint); ALTER TABLE public.orders ADD COLUMN n bigint CHECK (n > 0)":               blocks,
		"CREATE TABLE IF NOT EXISTS orders (id bigint PRIMARY KEY); ALTER TABLE orders ADD COLUMN n bigint CHECK (n > 0)": blocks,
		"SELECT id INTO notes FROM orders; ALTER TABLE notes ADD COLUMN n bigint CHECK (n > 0)":                           nil,
		// A rollback takes the new table back, and the old one is there again.
		"SAVEPOINT a; CREATE TABLE orders (id bigint PRIMARY KEY); ROLLBACK TO a; ALTER TABLE orders ADD COLUMN n bigint CHECK (n > 0)": blocks,
		"CREATE TABLE orders (id bigint PRIMARY KEY); SAVEPOINT a; ROLLBACK TO a; ALTER TABLE orders ADD COLUMN n bigint CHECK (n > 0)": nil,
		"SAVEPOINT a; CREATE TABLE orders (id bigint PRIMARY KEY); RELEASE a; ALTER TABLE orders ADD COLUMN n bigint CHECK (n > 0)":     nil,
		"CREATE TABLE orders (id bigint PRIMARY KEY); ROLLBACK; ALTER TABLE orders ADD COLUMN n bigint CHECK (n > 0)":                   {"locks-whole-table", "transaction-nesting"},
		"CREATE TABLE notes (id bigint PRIMARY KEY, EXCLUDE USING gist (id WITH =)); ALTER TABLE notes ADD EXCLUDE (id WITH =)":         nil,
	} {
		if got := runScript(t, "", map[string]string{"001_a.sql": "-- +goose Up\nSET LOCAL lock_timeout = '1s';\nSET LOCAL statement_timeout = '5s';\n" + sql + ";\n"}); !slices.Equal(got, want) {
			t.Errorf("%s: broke %v, want %v", sql, got, want)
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
		{"every row in an escaped block", `DO E'BEGIN\nDELETE FROM orders; RAISE NOTICE \'done\'; END';` + "\n", []string{"unread-sql"}},
		{"some rows in a block with a doubled quote", "DO 'BEGIN DELETE FROM orders WHERE a = ''it''''s'' OR b = ''''; END';\n", nil},
		{"every row in an escaped block after a text that ends in a backslash", `DO E'DECLARE x text; BEGIN x := ''C:\\''; DELETE FROM orders; END';` + "\n", []string{"unread-sql"}},
		{"some rows in an escaped block with a doubled quote", `DO E'BEGIN DELETE FROM orders WHERE a = \'it\'\'s\' OR b = \'\'; END';` + "\n", []string{"unread-sql"}},
		{"every row in a cursor WITH in a block", "DO $$ DECLARE c refcursor; BEGIN OPEN c FOR WITH d AS (DELETE FROM orders RETURNING id) SELECT id FROM d; END $$;\n", []string{"all-rows"}},
		{"every row under EXPLAIN ANALYZE in a loop", "DO $a$ DECLARE r record; BEGIN FOR r IN EXPLAIN ANALYZE DELETE FROM shop.b LOOP NULL; END LOOP; END $a$;\n", []string{"all-rows"}},
		{"every row under EXPLAIN ANALYZE behind a cursor", "DO $$ DECLARE c refcursor; BEGIN OPEN c FOR EXPLAIN (ANALYZE) UPDATE orders SET at = now(); END $$;\n", []string{"all-rows"}},
		{"every row in a COPY", "DO $a$ BEGIN COPY (DELETE FROM shop.b RETURNING id) TO '/dev/null'; END $a$;\n", []string{"all-rows"}},
		{"some rows in a COPY and under EXPLAIN", "DO $$ DECLARE r record; BEGIN COPY (DELETE FROM b WHERE id = 1 RETURNING id) TO '/dev/null'; FOR r IN EXPLAIN SELECT 1 LOOP NULL; END LOOP; END $$;\n", nil},
		{"every row between escape strings in a quoted block", `DO 'BEGIN PERFORM E''\; DELETE FROM shop.b; PERFORM E\; END';` + "\n", []string{"unread-sql"}},
		{"every row behind an escape string that a dollar quote comes before", `DO 'BEGIN PERFORM $q$''$q$; PERFORM e''\; DELETE FROM shop.b; PERFORM e\; END';` + "\n", []string{"unread-sql"}},
		{"every row between dollar quotes in a quoted block", "DO 'BEGIN PERFORM $q$''$q$; DELETE FROM shop.b; PERFORM $q$''$q$; END';\n", []string{"all-rows"}},
		{"a string that ends in e in a quoted block", "DO 'BEGIN PERFORM ''e'', ''vitamin e'', \"type e\"; /* it''s e'' */ PERFORM $q$ e'' $q$; -- e''\nEND';\n", nil},
		{"every row after a string that ends in e in a quoted block", "DO 'BEGIN PERFORM ''vitamin e''; DELETE FROM shop.b; PERFORM ''e''; END';\n", []string{"all-rows"}},
		{"an escape string after one that ends in e", `DO 'BEGIN PERFORM ''vitamin e'', $a$ '' $a$, ''it''''s e''; PERFORM E''\''''; DELETE FROM shop.b; PERFORM E''\''''; END';` + "\n", []string{"unread-sql"}},
		{"every row behind a cursor", "DO $$ DECLARE c refcursor; BEGIN OPEN c FOR DELETE FROM shop.b RETURNING id; END $$;\n", []string{"all-rows"}},
		{"every row behind a cursor that does not scroll", "DO $$ DECLARE c refcursor; BEGIN OPEN c NO SCROLL FOR UPDATE orders SET at = now() RETURNING id; END $$;\n", []string{"all-rows"}},
		{"every row in a cursor declared FOR", "DO $$ DECLARE c CURSOR FOR DELETE FROM shop.b RETURNING id; BEGIN OPEN c; END $$;\n", []string{"all-rows"}},
		{"every row in a cursor declared IS", "DO $$ DECLARE c NO SCROLL CURSOR (n int) IS DELETE FROM shop.b RETURNING id; BEGIN OPEN c(1); END $$;\n", []string{"all-rows"}},
		{"every row in a WITH of a declared cursor", "DO $$ DECLARE c CURSOR IS WITH d AS (DELETE FROM shop.b RETURNING id) SELECT id FROM d; BEGIN OPEN c; END $$;\n", []string{"all-rows"}},
		{"every row under EXPLAIN in a declared cursor", "DO $$ DECLARE c CURSOR IS EXPLAIN ANALYZE DELETE FROM shop.b; BEGIN OPEN c; END $$;\n", []string{"all-rows"}},
		{"every row in a WITH in brackets", "DO $$ DECLARE r record; c refcursor; BEGIN FOR r IN (WITH d AS (DELETE FROM shop.b RETURNING id) SELECT id FROM d) LOOP NULL; END LOOP; OPEN c FOR ((WITH d AS (UPDATE orders SET at = now() RETURNING id) SELECT id FROM d)); END $$;\n", []string{"all-rows"}},
		{"every row in a prepared statement", "DO $$ DECLARE r record; BEGIN PREPARE d AS DELETE FROM shop.b; FOR r IN EXPLAIN ANALYZE EXECUTE d LOOP NULL; END LOOP; END $$;\n", []string{"all-rows"}},
		{
			"some rows behind cursors",
			"DO $$ DECLARE a CURSOR FOR SELECT id FROM orders FOR UPDATE; b CURSOR (n int) IS DELETE FROM orders WHERE id = n RETURNING id; c refcursor; BEGIN OPEN c FOR SELECT id FROM orders FOR UPDATE; " +
				"OPEN c FOR TABLE orders FOR UPDATE; OPEN c SCROLL FOR SELECT id FROM orders WHERE at IS NULL; PERFORM cursor FROM orders FOR UPDATE; " +
				"OPEN c FOR UPDATE orders SET at = now() WHERE id = 1 RETURNING id; IF 1 IN (WITH x AS (SELECT 1 AS n) SELECT n FROM x) THEN DELETE FROM orders WHERE id = 2; END IF; END $$;\n",
			nil,
		},
		{"every row after a WITH in a condition", "DO $$ BEGIN IF 1 IN (WITH x AS (SELECT 1 AS n) SELECT n FROM x) THEN DELETE FROM orders; END IF; END $$;\n", []string{"all-rows"}},
		{"a typed string in a quoted block", "DO 'BEGIN PERFORM date''2026-01-01''; END';\n", nil},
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
		"ALTER TABLE v SET (security_invoker = false)":                                                         {"view-security-invoker"},
		"ALTER TABLE v SET (security_invoker = E'0')":                                                          {"view-security-invoker"},
		"ALTER TABLE v RESET (security_invoker)":                                                               {"view-security-invoker"},
		"CREATE VIEW security_invoker AS SELECT 1":                                                             {"view-security-invoker"},
		"CREATE SCHEMA s CREATE VIEW v AS SELECT 1":                                                            {"view-security-invoker"},
		"CREATE SCHEMA s CREATE VIEW v WITH (security_invoker = true) AS SELECT 1":                             nil,
		"CREATE SCHEMA s CREATE VIEW v1 WITH (security_invoker = true) AS SELECT 1 CREATE VIEW v2 AS SELECT 2": {"view-security-invoker"},
		"CREATE VIEW v WITH (security_invoker = E'false') AS SELECT 1":                                         {"view-security-invoker"},
		"CREATE VIEW v WITH (security_invoker = U&'\\0066alse') AS SELECT 1":                                   {"view-security-invoker"},
		"CREATE VIEW v WITH (security_invoker = 'bogus') AS SELECT 1":                                          {"view-security-invoker"},
		"CREATE VIEW v AS SELECT shop.set(security_invoker) FROM orders":                                       {"view-security-invoker"},
		"CREATE VIEW v WITH (security_invoker = true) AS SELECT reset(security_invoker) FROM orders":           nil,
		"ALTER TABLE v SET (security_invoker = true)":                                                          nil,
		"ALTER TABLE t SET (fillfactor = 70)":                                                                  nil,
		"ALTER TABLE t ALTER COLUMN security_invoker SET DEFAULT false":                                        nil,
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
		{"a grant and a lock", "DO $$ BEGIN GRANT SELECT ON orders TO PUBLIC; LOCK TABLE orders; END $$;\n", []string{"grant-to-public", "locks-whole-table"}},
		{"a function made in it", "DO $$ BEGIN CREATE FUNCTION f() RETURNS int LANGUAGE sql SECURITY DEFINER AS 'SELECT 1'; END $$;\n", []string{"definer-search-path"}},
		{"a role made in it", "DO $$ BEGIN CREATE ROLE app BYPASSRLS; END $$;\n", []string{"role-bypasses-rls"}},
		{"a grant to a role", "DO $$ BEGIN GRANT EXECUTE ON FUNCTION total(bigint) TO app; END $$;\n", nil},
		{"SQL from a string", "do $x$ begin if true then execute format('DROP TABLE %I; x', 'a') using 1; end if; end $x$;\n", []string{"unread-sql"}},
		{"SQL from a string in a loop", "DO $$ DECLARE r record; BEGIN FOR r IN EXECUTE 'DELETE FROM a RETURNING id' LOOP NULL; END LOOP; END $$;\n", []string{"unread-sql"}},
		{"SQL from a string behind a cursor", "DO $$ DECLARE c refcursor; BEGIN OPEN c FOR EXECUTE 'SELECT 1'; END $$;\n", []string{"unread-sql"}},
		{"another language", "DO LANGUAGE plperl $$ spi_exec_query('ALTER TABLE a DISABLE ROW LEVEL SECURITY'); $$;\n", []string{"unread-sql"}},
		{"another language after a body that reads like PL/pgSQL", "DO $$ BEGIN; DROP TABLE a; $$ LANGUAGE \"plpython3u\";\n", []string{"unread-sql"}},
		{"another language in quotes", "DO LANGUAGE 'plperl' $$ 1; $$;\n", []string{"unread-sql"}},
		{"PL/pgSQL by a quoted name", "DO LANGUAGE 'plpgsql' $$ BEGIN DROP TABLE a; END $$;\n", []string{"ban-drop-table"}},
		{"PL/pgSQL in capitals, after the body", "DO $$ BEGIN PERFORM 1; END $$ LANGUAGE PLpgSQL;\n", nil},
		{"a body in Unicode escapes", `DO U&'BEGIN \0044ROP TABLE a; END';` + "\n", []string{"unread-sql"}},
		{"a body in Unicode escapes of its own", `DO U&'BEGIN !0044ROP TABLE a; END' UESCAPE '!';` + "\n", []string{"unread-sql"}},
		{"nested DO block", "DO $a$ BEGIN DO $b$ BEGIN DROP TABLE t1; EXECUTE 'x'; END $b$; END $a$;\n", []string{"unread-sql"}},
		{"a body in hex escapes", `DO E'BEGIN \x44ROP TABLE t2; END';` + "\n", []string{"unread-sql"}},
		{"a body in octal escapes", `DO E'BEGIN \105XECUTE ''x''; END';` + "\n", []string{"unread-sql"}},
		{"a body in comment newline escape", `DO E'BEGIN -- comment\nDROP TABLE t3; END';` + "\n", []string{"unread-sql"}},
		{"adjacent string continuation", "DO 'BEGIN DR'\n'OP TABLE t4; END';\n", []string{"unread-sql"}},
		{"REPACK inside DO on 18", "DO $$ BEGIN REPACK orders; END $$;\n", []string{"postgres-19"}},
		{"a block that is read after one that is not", "DO LANGUAGE plperl $$ 1; $$;\nDO $$ BEGIN DROP TABLE a; EXECUTE 'x'; END $$;\n", []string{"ban-drop-table", "unread-sql"}},
		{"a lock that lets others write", "DO $$ BEGIN LOCK TABLE a IN ROW EXCLUSIVE MODE; END $$;\n", nil},
		{"words that are no statement", "DO $$ BEGIN RAISE NOTICE 'x; DROP TABLE a; EXECUTE b;'; /* DROP TABLE b; EXECUTE c; */ PERFORM CASE WHEN true THEN 1 ELSE 2 END; END $$;\n", nil},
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

	// Each EXECUTE and each block that is not read is named, on its own line.
	out, _ = execScript(t, "", map[string]string{"001_do.sql": up + "DO LANGUAGE plperl $$ 1; $$;\nDO $$ BEGIN\n  EXECUTE 'x';\nEND $$;\n"})
	for _, want := range []string{"migrations/001_do.sql:4: unread-sql: ", "migrations/001_do.sql:6: unread-sql: "} {
		if !strings.Contains(out, want) {
			t.Errorf("no %q in:\n%s", want, out)
		}
	}

	// A DO block still counts as a statement of a NO TRANSACTION file.
	alone := "-- +goose NO TRANSACTION\n-- +goose Up\nSET lock_timeout = '1s';\nSET statement_timeout = '5s';\nVACUUM a;\nDO $$ BEGIN PERFORM 1; END $$;\n"
	if got := runScript(t, "", map[string]string{"001_do.sql": alone}); !slices.Equal(got, []string{"no-transaction"}) {
		t.Errorf("a DO block beside VACUUM broke %v, want [no-transaction]", got)
	}

	// REPACK inside DO on PostgreSQL 19 is flagged under table-rewrite.
	if got := runScript(t, "19", map[string]string{"001_do.sql": up + "DO $$ BEGIN REPACK orders; END $$;\n"}); !slices.Equal(got, []string{"table-rewrite"}) {
		t.Errorf("REPACK in DO on 19 broke %v, want [table-rewrite]", got)
	}
}

// TestRepackAndLockingDDL holds PostgreSQL 18/19 table-rewrite, locking DDL,
// non-transactional statement detection, and keyword scoping.
func TestRepackAndLockingDDL(t *testing.T) {
	t.Parallel()

	const (
		up   = "-- +goose Up\nSET LOCAL lock_timeout = '1s';\nSET LOCAL statement_timeout = '5s';\n"
		notx = "-- +goose NO TRANSACTION\n-- +goose Up\nSET lock_timeout = '1s';\nSET statement_timeout = '5s';\n"
		conc = "-- +goose NO TRANSACTION\n-- +goose Up\nSET lock_timeout = 0;\nSET statement_timeout = 0;\n"
	)

	for _, tt := range []struct {
		name, pg, sql string
		want          []string
	}{
		{"REPACK orders on 19", "19", up + "REPACK orders;\n", []string{"table-rewrite"}},
		{"REPACK USING INDEX on 19", "19", up + "REPACK orders USING INDEX idx;\n", []string{"table-rewrite"}},
		{"bare REPACK in NO TRANSACTION on 19", "19", notx + "REPACK;\n", []string{"table-rewrite"}},
		{"bare REPACK in transaction on 19", "19", up + "REPACK;\n", []string{"table-rewrite", "transaction"}},
		{"REPACK CONCURRENTLY false on 19", "19", up + "REPACK (CONCURRENTLY false) orders;\n", []string{"table-rewrite"}},
		{"REPACK CONCURRENTLY true on 19", "19", conc + "REPACK (CONCURRENTLY true) orders;\n", nil},
		{"bare CLUSTER in NO TRANSACTION on 18", "18", notx + "CLUSTER;\n", []string{"table-rewrite"}},
		{"VACUUM FULL false on 18", "18", notx + "VACUUM (FULL false) orders;\n", nil},
		{"ALTER CONSTRAINT ENFORCED", "18", up + "ALTER TABLE orders ALTER CONSTRAINT c ENFORCED;\n", []string{"locks-whole-table"}},
		{"ALTER TABLE SET TABLESPACE", "18", up + "ALTER TABLE orders SET TABLESPACE fast;\n", []string{"locks-whole-table"}},
		{"ALTER INDEX SET TABLESPACE", "18", up + "ALTER INDEX orders_at SET TABLESPACE fast;\n", []string{"locks-whole-table"}},
		{"ALTER INDEX ALL IN TABLESPACE", "18", up + "ALTER INDEX ALL IN TABLESPACE slow SET TABLESPACE fast;\n", []string{"locks-whole-table"}},
		{"ALTER INDEX with a storage option", "18", up + "ALTER INDEX orders_at SET (fillfactor = 70);\n", nil},
		{"DISCARD ALL in transaction", "18", up + "DISCARD ALL;\n", []string{"transaction"}},
		{"DISCARD ALL in NO TRANSACTION", "18", notx + "DISCARD ALL;\n", nil},
		{"CREATE SUBSCRIPTION in transaction", "18", up + "CREATE SUBSCRIPTION s CONNECTION 'c' PUBLICATION p;\n", []string{"transaction"}},
		{"DROP SUBSCRIPTION in transaction", "18", up + "DROP SUBSCRIPTION s;\n", []string{"transaction"}},
		{"ALTER DATABASE SET TABLESPACE in transaction", "18", up + "ALTER DATABASE app SET TABLESPACE fast;\n", []string{"transaction"}},
		{"UPDATE SET expression is not set-expression", "18", up + "UPDATE rules SET expression = 'x' WHERE id = 1;\n", nil},
		{"CREATE FUNCTION concurrently is not transaction", "18", up + "CREATE FUNCTION concurrently() RETURNS void LANGUAGE sql AS $$ SELECT 1 $$;\n", nil},
		{"REINDEX TABLE system is not transaction", "18", up + "REINDEX TABLE system;\n", []string{"require-concurrent-reindex"}},
	} {
		if got := runScript(t, tt.pg, map[string]string{"001_a.sql": tt.sql}); !slices.Equal(got, tt.want) {
			t.Errorf("%s: broke %v, want %v", tt.name, got, tt.want)
		}
	}
}

// TestPrivilegeChecks holds that the privilege checks read a name as
// PostgreSQL does, in lower case unless it is quoted (gram.y, RoleSpec and
// AlterOptRoleElem), and a function's own settings alone.
func TestPrivilegeChecks(t *testing.T) {
	t.Parallel()

	const definer = "CREATE FUNCTION f(\"search_path\" text) RETURNS int LANGUAGE sql SECURITY DEFINER%s AS $$ SELECT 1 $$;\n"

	path, public, bypass, open := []string{"definer-search-path"}, []string{"grant-to-public"}, []string{"role-bypasses-rls"}, []string{"open-rls-policy"}

	for _, tt := range []struct {
		sql  string
		want []string
	}{
		{fmt.Sprintf(definer, ""), path},
		{fmt.Sprintf(definer, " SET lock_timeout = '1s'"), path},
		{fmt.Sprintf(definer, " SET search_path TO DEFAULT"), path},
		{fmt.Sprintf(definer, " SET app.search_path = 'x'"), path},
		{fmt.Sprintf(definer, " SET search_path.app = 'x'"), path},
		{fmt.Sprintf(definer, " SET \"app.search_path\" = 'x'"), path},
		{fmt.Sprintf(definer, " SET search_path = '' SET lock_timeout TO DEFAULT"), nil},
		{fmt.Sprintf(definer, " SET search_path = '' SET app.search_path TO DEFAULT"), nil},
		{fmt.Sprintf(definer, " SET \"Search_Path\" TO shop, pg_temp"), nil},
		{fmt.Sprintf(definer, " SET search_path = pg_catalog, pg_temp"), nil},
		{fmt.Sprintf(definer, " SET search_path = 'shop', 'pg_temp'"), nil},
		{fmt.Sprintf(definer, " SET search_path = 'shop, pg_temp'"), path},
		{fmt.Sprintf(definer, " SET search_path FROM CURRENT"), nil},
		{fmt.Sprintf(definer, " SET SCHEMA 'shop'"), path},
		{fmt.Sprintf(definer, " SET search_path = pg_temp, shop"), path},
		{fmt.Sprintf(definer, " SET search_path = shop"), path},
		{fmt.Sprintf(definer, " SET search_path = pg_temp"), path},
		{fmt.Sprintf(definer, " SET search_path = '' SET search_path = pg_temp, shop"), path},
		{"CREATE PROCEDURE p() LANGUAGE sql EXTERNAL SECURITY DEFINER AS $$ SELECT 1 $$;\n", path},
		{"GRANT SELECT ON orders TO GROUP Public WITH GRANT OPTION;\n", public},
		{"GRANT SELECT ON orders TO \"public\";\n", public},
		{"GRANT SELECT ON orders TO \"PUBLIC\", \"public orders\";\n", nil},
		{"ALTER DEFAULT PRIVILEGES FOR ROLE migrator IN SCHEMA shop GRANT EXECUTE ON FUNCTIONS TO PUBLIC;\n", public},
		{"CREATE SCHEMA shop GRANT USAGE ON SEQUENCE numbers TO PUBLIC;\n", public},
		{"CREATE USER helper PASSWORD NULL bypassrls;\n", bypass},
		{"CREATE GROUP helpers superuser;\n", bypass},
		{"CREATE ROLE bypassrls;\n", nil},
		{"CREATE ROLE helper IN ROLE superuser;\n", nil},
		{"CREATE POLICY p ON orders USING ((TRUE));\n", open},
		{"CREATE POLICY p ON orders USING ('t'::boolean);\n", open},
		{"CREATE POLICY p ON orders USING (true::boolean);\n", open},
		{"CREATE POLICY p ON orders USING (NOT false);\n", open},
		{"CREATE POLICY p ON orders USING (NOT 'f'::bool);\n", open},
		{"CREATE POLICY p ON orders USING (CAST('true' AS boolean));\n", open},
		{"CREATE POLICY p ON orders USING (bool 't');\n", open},
		{"CREATE POLICY p ON orders USING (E'true'::boolean);\n", open},
		{"CREATE POLICY p ON orders USING (e' T '::boolean);\n", open},
		{"CREATE POLICY p ON orders USING (E'\\x74rue'::boolean);\n", open},
		{"CREATE POLICY p ON orders USING (U&'\\0074rue'::boolean);\n", open},
		{"CREATE POLICY p ON orders USING (U&'on'::boolean);\n", open},
		{"CREATE POLICY p ON orders USING ($$true$$::boolean);\n", open},
		{"CREATE POLICY p ON orders USING ($yes$1$yes$::boolean);\n", open},
		{"CREATE POLICY p ON orders USING (NOT E'false'::boolean);\n", open},
		{"CREATE POLICY p ON orders USING (E'false'::boolean);\n", nil},
		{"CREATE POLICY p ON orders USING ($$false$$::boolean);\n", nil},
		{"CREATE POLICY p ON orders USING (NOT $$true$$::boolean);\n", nil},
		{"CREATE POLICY p ON orders USING (kind = E'\\x74rue');\n", nil},
		{"CREATE POLICY p ON orders USING (NOT true);\n", nil},
		{"CREATE POLICY p ON orders USING (false);\n", nil},
		{"CREATE POLICY p ON orders FOR ALL TO app, Public USING (true) WITH CHECK (id = 1);\n", open},
		{"CREATE POLICY p ON orders AS PERMISSIVE FOR INSERT WITH CHECK (true);\n", open},
		{"CREATE POLICY p ON orders FOR DELETE TO \"public\" USING (true);\n", open},
		{"CREATE POLICY p ON orders FOR SELECT USING (true);\n", nil},
		{"CREATE POLICY p ON orders TO CURRENT_USER USING (true);\n", nil},
		{"CREATE POLICY p ON orders TO \"PUBLIC\" USING (true);\n", nil},
		{"CREATE POLICY p ON orders AS RESTRICTIVE USING (true) WITH CHECK (id = 1);\n", nil},
		{"CREATE POLICY p ON orders USING (open = true) WITH CHECK (coalesce(open, true));\n", nil},
	} {
		if got := runScript(t, "", map[string]string{"001_a.sql": "-- +goose Up\nSET LOCAL lock_timeout = '1s';\nSET LOCAL statement_timeout = '5s';\n" + tt.sql}); !slices.Equal(got, tt.want) {
			t.Errorf("%s: broke %v, want %v", strings.TrimSpace(tt.sql), got, tt.want)
		}
	}
}

// TestOneOwner holds that one statement breaks one rule, squawk's or the kit's,
// so a reviewed one needs one exception. squawk reports TRUNCATE only with
// CASCADE, and a role's options only in ALTER ROLE.
func TestOneOwner(t *testing.T) {
	t.Parallel()

	for sql, want := range map[string]string{
		"TRUNCATE orders":                                          "truncate",
		"TRUNCATE orders RESTRICT":                                 "truncate",
		"TRUNCATE orders CASCADE":                                  "ban-truncate-cascade",
		"TRUNCATE orders, carts RESTART IDENTITY CASCADE":          "ban-truncate-cascade",
		"CREATE ROLE app BYPASSRLS":                                "role-bypasses-rls",
		"CREATE ROLE app SUPERUSER":                                "role-bypasses-rls",
		"CREATE ROLE app SUPERUSER BYPASSRLS":                      "role-bypasses-rls",
		"ALTER ROLE app BYPASSRLS":                                 "ban-alter-role-options",
		"ALTER ROLE app SUPERUSER":                                 "ban-alter-role-options",
		"ALTER USER app WITH SUPERUSER BYPASSRLS":                  "ban-alter-role-options",
		"CREATE POLICY p ON orders USING (true) WITH CHECK (true)": "open-rls-policy",
		"ALTER POLICY p ON orders USING (true)":                    "ban-alter-policy-condition",
	} {
		out, err := execScript(t, "", map[string]string{"001_a.sql": "-- +goose Up\nSET LOCAL lock_timeout = '1s';\nSET LOCAL statement_timeout = '5s';\n" + sql + ";\n"})

		m := finding.FindStringSubmatch(out)
		if err == nil || m == nil || m[1] != want || strings.Count(out, "\n") != 1 {
			t.Errorf("%s: want one finding, %s, got:\n%s", sql, want, out)
		}
	}
}

// TestCreatedHere holds that row level security, REVOKE and ENABLE ALWAYS
// TRIGGER pass on an object the same file creates, which no client uses yet,
// and on no other.
func TestCreatedHere(t *testing.T) {
	t.Parallel()

	const (
		up      = "-- +goose Up\nSET LOCAL lock_timeout = '1s';\nSET LOCAL statement_timeout = '5s';\n"
		table   = "CREATE TABLE shop.\"orders\" (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY);\n"
		purge   = "FUNCTION purge() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$ DELETE FROM shop.sessions WHERE ended $$;\n"
		trigger = "CREATE TRIGGER kept BEFORE UPDATE ON shop.orders FOR EACH ROW EXECUTE FUNCTION shop.refuse();\n"
	)

	rls, revoke, always := []string{"ban-alter-row-level-security"}, []string{"ban-revoke"}, []string{"ban-disable-trigger"}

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
		{"an overloaded function", "CREATE FUNCTION f(int) RETURNS void LANGUAGE sql AS $$ SELECT 1 $$;\nREVOKE ALL ON FUNCTION f(text) FROM PUBLIC;\n", revoke},
		{"a function with a matching alias signature", "CREATE FUNCTION f(a integer) RETURNS void LANGUAGE sql AS $$ SELECT 1 $$;\nREVOKE ALL ON FUNCTION f(int) FROM PUBLIC;\n", nil},
		{"a function named without its arguments", "CREATE FUNCTION shop.f(a int) RETURNS void LANGUAGE sql AS $$ SELECT 1 $$;\nREVOKE ALL ON FUNCTION shop.f FROM PUBLIC;\n", nil},
		{"a procedure and a routine named without their arguments", "CREATE PROCEDURE p(a int) LANGUAGE sql AS $$ SELECT 1 $$;\nREVOKE ALL ON PROCEDURE p FROM PUBLIC;\nREVOKE ALL ON ROUTINE p FROM PUBLIC;\n", nil},
		{"another function named without its arguments", "CREATE FUNCTION shop.f(a int) RETURNS void LANGUAGE sql AS $$ SELECT 1 $$;\nREVOKE ALL ON FUNCTION f FROM PUBLIC;\n", revoke},
		{"one of two functions named without their arguments", "CREATE FUNCTION f(a int) RETURNS void LANGUAGE sql AS $$ SELECT 1 $$;\nREVOKE ALL ON FUNCTION f, g FROM PUBLIC;\n", revoke},
		{"a function that is replaced, named without its arguments", "CREATE OR REPLACE " + purge + "REVOKE ALL ON FUNCTION purge FROM PUBLIC;\n", revoke},
		{"a function made in a DO block, named without its arguments", "DO $a$ BEGIN CREATE FUNCTION f() RETURNS void LANGUAGE sql AS $$ SELECT 1 $$; END $a$;\nREVOKE ALL ON FUNCTION f FROM PUBLIC;\n", revoke},
		{
			"a function whose types have modifiers",
			"CREATE FUNCTION f(a varchar(10), b numeric(10, 2), c character(3), d bit varying(8), e timestamp(3) with time zone, g time(0) without time zone, h numeric(4)[]) RETURNS void LANGUAGE sql AS $$ SELECT 1 $$;\n" +
				"REVOKE ALL ON FUNCTION f(varchar, numeric, char, varbit, timestamptz, time, numeric[]) FROM PUBLIC;\n",
			nil,
		},
		{
			"a function whose types have modifiers in the REVOKE",
			"CREATE FUNCTION f(a varchar, b decimal, c float8, d varbit, e timestamptz, g interval, h interval, i int[]) RETURNS void LANGUAGE sql AS $$ SELECT 1 $$;\n" +
				"REVOKE ALL ON FUNCTION f(character varying(10), dec(10,2), float, bit varying, timestamp (6) with time zone, interval day to second(3), interval(2), int[3][3]) FROM PUBLIC;\n",
			nil,
		},
		{"float by its precision", "CREATE FUNCTION f(a float, b float(24), c float(25)) RETURNS void LANGUAGE sql AS $$ SELECT 1 $$;\nREVOKE ALL ON FUNCTION f(double precision, real, double precision) FROM PUBLIC;\n", nil},
		{"float of another precision", "CREATE FUNCTION f(a float(24)) RETURNS void LANGUAGE sql AS $$ SELECT 1 $$;\nREVOKE ALL ON FUNCTION f(double precision) FROM PUBLIC;\n", revoke},
		{"the type \"char\", which is not char", "CREATE FUNCTION f(a \"char\") RETURNS void LANGUAGE sql AS $$ SELECT 1 $$;\nREVOKE ALL ON FUNCTION f(char) FROM PUBLIC;\n", revoke},
		{
			"a function whose arrays are written ARRAY",
			"CREATE FUNCTION f(a int ARRAY, b varchar(10) array[3], c text[], d float(24) ARRAY) RETURNS void LANGUAGE sql AS $$ SELECT 1 $$;\nREVOKE ALL ON FUNCTION f(int[], varchar[], text ARRAY[4], real[]) FROM PUBLIC;\n",
			nil,
		},
		{"an array written ARRAY is another type", "CREATE FUNCTION f(a int ARRAY) RETURNS void LANGUAGE sql AS $$ SELECT 1 $$;\nREVOKE ALL ON FUNCTION f(int) FROM PUBLIC;\n", revoke},
		{"an array is another type", "CREATE FUNCTION f(a varchar(10)) RETURNS void LANGUAGE sql AS $$ SELECT 1 $$;\nREVOKE ALL ON FUNCTION f(varchar[]) FROM PUBLIC;\n", revoke},
		{"a conditional table inside DO", "DO $$ BEGIN IF false THEN CREATE TABLE orders (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY); END IF; END $$;\nALTER TABLE orders ENABLE ROW LEVEL SECURITY;\nREVOKE ALL ON orders FROM PUBLIC;\n", append(rls, revoke...)},
		{"a mixed-quote schema and table", "CREATE TABLE \"Shop\".ORDERS (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY);\nALTER TABLE \"Shop\".orders ENABLE ROW LEVEL SECURITY;\n", nil},
		{"a quoted uppercase table does not match lowercase", "CREATE TABLE \"Shop\".\"ORDERS\" (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY);\nALTER TABLE \"Shop\".orders ENABLE ROW LEVEL SECURITY;\n", rls},
		{"a schema", "CREATE SCHEMA shop;\nREVOKE ALL ON SCHEMA shop FROM PUBLIC;\n", nil},
		{"another table", table + "ALTER TABLE shop.users ENABLE ROW LEVEL SECURITY;\n", rls},
		{"turned off again", table + "ALTER TABLE shop.orders DISABLE ROW LEVEL SECURITY;\n", rls},
		{"a table that may be there", strings.Replace(table, "TABLE", "TABLE IF NOT EXISTS", 1) + "ALTER TABLE shop.orders ENABLE ROW LEVEL SECURITY;\n", rls},
		{"a table made after", "ALTER TABLE shop.orders ENABLE ROW LEVEL SECURITY;\n" + table, rls},
		{"a policy with the name of a table", "CREATE POLICY orders ON orders USING (id = 1);\nALTER TABLE orders ENABLE ROW LEVEL SECURITY;\n", rls},
		{"one of two tables", table + "REVOKE ALL ON shop.orders, shop.users FROM PUBLIC;\n", revoke},
		{"a function that is replaced", "CREATE OR REPLACE " + purge + "REVOKE ALL ON FUNCTION purge() FROM PUBLIC;\n", revoke},
		{"a role", "CREATE SCHEMA shop;\nREVOKE shop FROM app;\n", revoke},
		{"an always-on trigger", trigger + "ALTER TABLE shop.orders ENABLE ALWAYS TRIGGER kept;\n", nil},
		{"a temporary table emptied", "CREATE TEMP TABLE picked (id bigint);\nTRUNCATE picked;\n", nil},
		{"a temporary table emptied by its schema", "CREATE TEMPORARY TABLE Picked (id bigint);\nTRUNCATE \"picked\", pg_temp.picked;\n", nil},
		{"a table emptied behind a temporary one", "CREATE TEMP TABLE users (id bigint);\nTRUNCATE public.users;\n", []string{"truncate"}},
		{"a table emptied after a temporary one is gone", "CREATE TEMP TABLE users (id bigint);\nDROP TABLE users;\nTRUNCATE users;\n", []string{"ban-drop-table", "truncate"}},
		{"a temporary table emptied beside an old one", "CREATE TEMP TABLE picked AS SELECT 1 AS id;\nTRUNCATE picked, shop.orders;\n", []string{"truncate"}},
		{"a temporary table that may be there already", "CREATE TEMP TABLE IF NOT EXISTS picked (id bigint);\nTRUNCATE picked;\n", nil},
		{"a temporary table made by its schema", "CREATE TABLE pg_temp.picked (id bigint);\nTRUNCATE picked;\n", nil},
		{"a temporary table made by SELECT INTO", "SELECT id INTO TEMP picked FROM users;\nWITH x AS (SELECT 1 AS id) SELECT id INTO TEMPORARY TABLE chosen FROM x;\nTRUNCATE picked, chosen;\n", nil},
		{"a table made by SELECT INTO", "SELECT id INTO picked FROM users;\nTRUNCATE picked;\n", []string{"truncate"}},
		{"a temporary table older than the savepoint", "CREATE TEMP TABLE picked (id bigint);\nSAVEPOINT a;\nCREATE TEMP TABLE others (id bigint);\nROLLBACK TO a;\nTRUNCATE picked;\n", nil},
		{"a temporary table beside a savepoint name that is used again", "SAVEPOINT a;\nRELEASE a;\nCREATE TEMP TABLE picked (id bigint);\nSAVEPOINT a;\nROLLBACK TO a;\nTRUNCATE picked;\n", nil},
		{"a temporary table of the first of two savepoints with one name", "SAVEPOINT a;\nCREATE TEMP TABLE orders (id bigint);\nSAVEPOINT a;\nRELEASE a;\nROLLBACK TO a;\nTRUNCATE orders;\n", []string{"truncate"}},
		{"a temporary table that got another name", "CREATE TEMP TABLE picked (id bigint);\nALTER TABLE picked RENAME TO chosen;\nTRUNCATE chosen;\n", []string{"renaming-table"}},
		{"a temporary table whose column got another name", "CREATE TEMP TABLE picked (id bigint);\nALTER TABLE picked RENAME COLUMN id TO picked_id;\nTRUNCATE picked;\n", []string{"renaming-column"}},
		{"a temporary table that a COMMIT keeps", "CREATE TEMP TABLE picked (id bigint) ON COMMIT DELETE ROWS;\nCOMMIT;\nTRUNCATE picked;\n", []string{"transaction-nesting"}},
		// The temporary table is not there, or not any more, so the TRUNCATE empties the real one.
		{"a temporary table that a DO block may make", "DO $$ BEGIN IF to_regclass('public.orders') IS NULL THEN CREATE TEMP TABLE orders (id bigint); END IF; END $$;\nTRUNCATE orders;\n", []string{"truncate"}},
		{"a temporary table of a savepoint that was rolled back", "SAVEPOINT a;\nCREATE TEMP TABLE orders (id bigint);\nROLLBACK TO a;\nTRUNCATE orders;\n", []string{"truncate"}},
		{"a temporary table of an outer savepoint", "SAVEPOINT a;\nCREATE TEMP TABLE orders (id bigint);\nSAVEPOINT b;\nROLLBACK TO SAVEPOINT \"a\";\nTRUNCATE orders;\n", []string{"truncate"}},
		{"a temporary table of a transaction that was rolled back", "CREATE TEMP TABLE orders (id bigint);\nROLLBACK;\nTRUNCATE orders;\n", []string{"transaction-nesting", "truncate"}},
		{"a temporary table that a COMMIT drops", "CREATE TEMP TABLE orders (id bigint) ON COMMIT DROP;\nCOMMIT;\nTRUNCATE orders;\n", []string{"transaction-nesting", "truncate"}},
		{"a renamed temporary table that a COMMIT drops", "CREATE TEMP TABLE picked ON COMMIT DROP AS SELECT 1 AS id;\nALTER TABLE picked RENAME TO orders;\nCOMMIT;\nTRUNCATE orders;\n", []string{"renaming-table", "transaction-nesting", "truncate"}},
		{"the old name of a temporary table", "CREATE TEMP TABLE orders (id bigint);\nALTER TABLE orders RENAME TO picked;\nTRUNCATE orders;\n", []string{"renaming-table", "truncate"}},
		{"a new name that was rolled back", "CREATE TEMP TABLE picked (id bigint);\nSAVEPOINT a;\nALTER TABLE picked RENAME TO orders;\nROLLBACK TO a;\nTRUNCATE orders;\n", []string{"renaming-table", "truncate"}},
		{"a new name that a DO block may give", "CREATE TEMP TABLE picked (id bigint);\nDO $$ BEGIN IF random() > 1 THEN ALTER TABLE picked RENAME TO orders; END IF; END $$;\nTRUNCATE orders;\n", []string{"renaming-table", "truncate"}},
		{"a temporary table that was discarded", "CREATE TEMP TABLE orders (id bigint);\nDISCARD TEMP;\nTRUNCATE orders;\n", []string{"truncate"}},
		{"a temporary view that is gone", "CREATE TEMP VIEW orders WITH (security_invoker = true) AS SELECT 1 AS id;\nDROP VIEW orders;\nTRUNCATE orders;\n", []string{"ban-drop-view", "truncate"}},
		{"a table emptied that may be there already", "CREATE TABLE IF NOT EXISTS shop.orders (id bigint);\nTRUNCATE shop.orders;\n", []string{"truncate"}},
		{"an always-on trigger with row level security", table + trigger + "ALTER TABLE shop.orders ENABLE ROW LEVEL SECURITY, ENABLE ALWAYS TRIGGER \"kept\";\n", nil},
		{"an always-on trigger on another table", trigger + "ALTER TABLE shop.users ENABLE ALWAYS TRIGGER kept;\n", always},
		{"another trigger", trigger + "ALTER TABLE shop.orders ENABLE ALWAYS TRIGGER kept, ENABLE ALWAYS TRIGGER old;\n", always},
		{"a trigger that is replaced", strings.Replace(trigger, "CREATE", "CREATE OR REPLACE", 1) + "ALTER TABLE shop.orders ENABLE ALWAYS TRIGGER kept;\n", always},
		{"a trigger turned off", trigger + "ALTER TABLE shop.orders DISABLE TRIGGER kept;\n", always},
		{"a trigger for replicas alone", trigger + "ALTER TABLE shop.orders ENABLE REPLICA TRIGGER kept;\n", always},
		{"an old table's row level security beside a new trigger", trigger + "ALTER TABLE shop.orders ENABLE ALWAYS TRIGGER kept, ENABLE ROW LEVEL SECURITY;\n", append(rls, always...)},
	} {
		if got := runScript(t, "", map[string]string{"001_new.sql": up + tt.sql}); !slices.Equal(got, tt.want) {
			t.Errorf("%s: broke %v, want %v", tt.name, got, tt.want)
		}
	}
}

var migrationChecks = []string{
	"squawk-ignore", "no-down", "transaction", "no-transaction", "table-rewrite", "postgres-19", "set-expression", "view-security-invoker", "all-rows",
	"definer-search-path", "grant-to-public", "truncate", "role-bypasses-rls", "open-rls-policy", "locks-whole-table", "validate-under-lock", "unread-sql",
}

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
		option string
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
		{name: "the migration main merged since, mutated on the branch", change: all(mainMovesOn("svc/migrations/21_m.sql", "svc/migrations/21_m.sql", fmt.Sprintf(table, "m")), write("svc/migrations/21_m.sql", fmt.Sprintf(table, "mutated"))), want: "svc/migrations/21_m.sql: modified, but origin/main already has it"},
		{name: "current directory as ./", cwd: "svc/migrations", arg: "./"},
		{name: "path containing equals sign", change: all(write("env=prod/001_a.sql", fmt.Sprintf(table, "a")), write("env=prod/002_b.sql", "-- +goose Up\nSET lock_timeout = '1s';\nSET statement_timeout = '5s';\nDROP TABLE orders;\n")), arg: "env=prod", want: "env=prod/002_b.sql:4:1: warning: ban-drop-table"},
		{name: "directory starting with dash", change: write("-migrations/001_a.sql", fmt.Sprintf(table, "a")), option: "--", arg: "-migrations"},
		{name: "folded without the flag", change: all(remove("svc/migrations/8_a.sql"), remove("svc/migrations/9_b.sql"), write("svc/migrations/10_base.sql", fmt.Sprintf(table, "a"))), want: "svc/migrations/9_b.sql: removed"},
		{name: "folded", change: all(remove("svc/migrations/8_a.sql"), remove("svc/migrations/9_b.sql"), write("svc/migrations/10_base.sql", fmt.Sprintf(table, "a"))), env: "ALLOW_BASELINE_FOLD=1"},
		{name: "folded, by option", change: all(remove("svc/migrations/8_a.sql"), remove("svc/migrations/9_b.sql"), write("svc/migrations/10_base.sql", fmt.Sprintf(table, "a")), write("svc/migrations/11_more.sql", fmt.Sprintf(table, "b"))), option: "--baseline-fold"},
		{name: "folded in part", change: all(remove("svc/migrations/8_a.sql"), write("svc/migrations/10_base.sql", fmt.Sprintf(table, "a"))), env: "ALLOW_BASELINE_FOLD=1", want: "svc/migrations/: not a baseline fold: svc/migrations/9_b.sql is still there"},
		{name: "folded into an old version", change: all(remove("svc/migrations/8_a.sql"), remove("svc/migrations/9_b.sql"), write("svc/migrations/7_base.sql", fmt.Sprintf(table, "a"))), env: "ALLOW_BASELINE_FOLD=1", want: "svc/migrations/7_base.sql: sorts before or equal to svc/migrations/9_b.sql"},
		{name: "folded into a merged file", change: all(remove("svc/migrations/8_a.sql"), write("svc/migrations/9_b.sql", fmt.Sprintf(table, "a"))), env: "ALLOW_BASELINE_FOLD=1", want: "svc/migrations/9_b.sql: modified"},
		{name: "folded with no baseline", change: all(remove("svc/migrations/8_a.sql"), remove("svc/migrations/9_b.sql"), write("svc/migrations/other/1_x.sql", fmt.Sprintf(table, "a"))), env: "ALLOW_BASELINE_FOLD=1", want: "svc/migrations/: not a baseline fold: no new migration replaces"},
		{name: "folded without a migration main merged since", change: all(mainMovesOn("svc/migrations/20_m.sql", "svc/migrations/30_base.sql", fmt.Sprintf(table, "m")), remove("svc/migrations/8_a.sql"), remove("svc/migrations/9_b.sql")), env: "ALLOW_BASELINE_FOLD=1", want: "svc/migrations/: not a baseline fold: origin/main also has svc/migrations/20_m.sql"},
		{name: "edited, with the fold flag", change: write("svc/migrations/9_b.sql", fmt.Sprintf(table, "edited")), env: "ALLOW_BASELINE_FOLD=1", want: "svc/migrations/9_b.sql: modified"},
		{name: "unchanged, with the fold flag", env: "ALLOW_BASELINE_FOLD=1"},
		{name: "an unknown option", option: "--fold", want: "unknown option: --fold"},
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

		args := []string{script, arg}
		if tt.option != "" {
			args = []string{script, tt.option, arg}
		}

		cmd := exec.CommandContext(t.Context(), "sh", args...)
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

// TestHistoryOnly holds that the history check runs alone, with no squawk on
// the PATH, on migrations that are not PostgreSQL's.
func TestHistoryOnly(t *testing.T) {
	t.Parallel()

	script, err := filepath.Abs(filepath.Join("scripts", "check-migrations.sh"))
	if err != nil {
		t.Fatal(err)
	}

	const table = "CREATE TABLE `%s` (`id` integer PRIMARY KEY AUTOINCREMENT);\n"

	for _, tt := range []struct {
		name   string
		change func(t *testing.T, root string)
		args   []string
		env    []string
		want   string
	}{
		{name: "unchanged", env: []string{"HISTORY_ONLY=1"}},
		{name: "a new migration, by option", args: []string{"--history-only"}, change: write("svc/migrations/10_c.sql", "DROP TABLE `a`;\n")},
		{name: "edited", env: []string{"HISTORY_ONLY=1"}, change: write("svc/migrations/9_b.sql", "SELECT 1;\n"), want: "svc/migrations/9_b.sql: modified"},
		{name: "older version", args: []string{"--history-only"}, change: write("svc/migrations/7_a.sql", "SELECT 1;\n"), want: "sorts before or equal to"},
		{name: "folded", args: []string{"--history-only", "--baseline-fold"}, change: all(remove("svc/migrations/8_a.sql"), remove("svc/migrations/9_b.sql"), write("svc/migrations/10_c.sql", "SELECT 1;\n"))},
		{name: "nothing to run", env: []string{"HISTORY_ONLY=1", "SKIP_HISTORY_CHECK=1"}, want: "leave nothing to check"},
		{name: "the linter it leaves out", want: "squawk is not installed"},
	} {
		root := historyRepo(t, fmt.Sprintf(table, "a"), fmt.Sprintf(table, "b"))
		if tt.change != nil {
			tt.change(t, root)
		}

		cmd := exec.CommandContext(t.Context(), "sh", append(append([]string{script}, tt.args...), "svc/migrations")...)
		cmd.Dir = root
		cmd.Env = append([]string{"PATH=/usr/bin:/bin", "BASE_REF=origin/main"}, tt.env...)

		out, err := cmd.CombinedOutput()
		if (err != nil) != (tt.want != "") || !strings.Contains(string(out), tt.want) {
			t.Errorf("%s: got %v, want %q:\n%s", tt.name, err, tt.want, out)
		}
	}
}

// TestExceptions holds that an entry of the exceptions file excuses one rule on
// one exact statement of one migration, and fails once it excuses nothing.
func TestExceptions(t *testing.T) {
	t.Parallel()

	script, err := filepath.Abs(filepath.Join("scripts", "check-migrations.sh"))
	if err != nil {
		t.Fatal(err)
	}

	const (
		up  = "-- +goose Up\nSET LOCAL lock_timeout = '1s';\nSET LOCAL statement_timeout = '5s';\n"
		sql = "TRUNCATE\n    drafts;\nTRUNCATE carts;\n" +
			"ALTER TABLE orders\n    ADD COLUMN note text,\n    DROP COLUMN old_note;\n/* 日本語 */ ALTER TABLE orders DROP COLUMN ref;\n" +
			"DO $$ BEGIN EXECUTE 'SELECT ' || 1; END $$;\nDO 'BEGIN DROP POLICY own ON orders; END';\nDO LANGUAGE plperl $$ 1; $$;\n" +
			"WITH d AS (DELETE FROM orders RETURNING id) SELECT id FROM d;\n" +
			"DO 'BEGIN UPDATE orders SET note = ''x''; END';\n"
		every = "# Reviewed: nobody reads these tables yet.\n\n" +
			"migrations/001_a.sql | truncate | TRUNCATE drafts;\n" +
			"migrations/001_a.sql | truncate | TRUNCATE carts\n" +
			"migrations/001_a.sql | ban-drop-column | ALTER TABLE orders ADD COLUMN note text, DROP COLUMN old_note\n" +
			"migrations/001_a.sql | ban-drop-column | ALTER TABLE orders DROP COLUMN ref\n" +
			"migrations/001_a.sql | unread-sql | EXECUTE 'SELECT ' || 1\n" +
			"migrations/001_a.sql | ban-drop-policy | DROP POLICY own ON orders\n" +
			"migrations/001_a.sql | unread-sql | DO LANGUAGE plperl $$ 1; $$\n" +
			"migrations/001_a.sql | all-rows | WITH d AS (DELETE FROM orders RETURNING id) SELECT id FROM d\n" +
			"migrations/001_a.sql | all-rows | UPDATE orders SET note = 'x'\n"
	)

	for _, tt := range []struct {
		name, exceptions string
		want             []string // parts of the output's lines, one each, none when the script passes
	}{
		{"every finding", every, nil},
		{
			"none", "# nothing\n",
			[]string{"001_a.sql:4: truncate", "001_a.sql:6: truncate", "001_a.sql:14: all-rows", "001_a.sql:15: all-rows", "001_a.sql:13: unread-sql", "001_a.sql:11: unread-sql", "001_a.sql:9:5: warning: ban-drop-column", "001_a.sql:10:36: warning: ban-drop-column", "001_a.sql:12:11: warning: ban-drop-policy"},
		},
		{"one of two statements", strings.Replace(every, "migrations/001_a.sql | truncate | TRUNCATE carts\n", "", 1), []string{"001_a.sql:6: truncate"}},
		{"one of two of squawk's", strings.Replace(every, "migrations/001_a.sql | ban-drop-column | ALTER TABLE orders DROP COLUMN ref\n", "", 1), []string{"001_a.sql:10:36: warning: ban-drop-column"}},
		{"another statement", every + "migrations/001_a.sql | truncate | TRUNCATE orders\n", []string{"reviewed.txt:12: this exception"}},
		{"another rule", every + "migrations/001_a.sql | ban-drop-table | TRUNCATE carts\n", []string{"reviewed.txt:12: this exception"}},
		{"another migration", every + "migrations/002_b.sql | truncate | TRUNCATE carts\n", []string{"reviewed.txt:12: this exception"}},
		{"the same entry twice", every + "migrations/001_a.sql | truncate | TRUNCATE carts\n", []string{"reviewed.txt:12: this exception"}},
		{"no statement", every + "migrations/001_a.sql | truncate\n", []string{"reviewed.txt:12: want"}},
	} {
		for _, reporter := range []string{"gcc", "tty"} {
			if reporter == "tty" && tt.name == "none" {
				continue // squawk's own report, several lines a finding
			}

			root := t.TempDir()
			write("migrations/001_a.sql", up+sql)(t, root)
			write("migrations/002_b.sql", up+"ALTER TABLE orders ADD COLUMN note text;\n")(t, root)
			write("reviewed.txt", tt.exceptions)(t, root)

			// The option in one run, and the variable in the other.
			args, env := []string{script, "--exceptions", "reviewed.txt", "migrations"}, "SQUAWK_REPORTER=gcc"
			if reporter == "tty" {
				args, env = []string{script, "migrations"}, "MIGRATION_EXCEPTIONS_FILE=reviewed.txt"
			}

			cmd := exec.CommandContext(t.Context(), "sh", args...)
			cmd.Dir = root
			cmd.Env = append(os.Environ(), "SKIP_HISTORY_CHECK=1", env)

			out, err := cmd.CombinedOutput()
			// squawk's tty report says so when a file has no finding.
			lines := slices.DeleteFunc(strings.Split(string(out), "\n"), func(line string) bool {
				return line == "" || strings.HasPrefix(line, "Found 0 issues")
			})

			ok := (err != nil) == (len(tt.want) > 0) && len(lines) == len(tt.want)
			for i := 0; ok && i < len(lines); i++ {
				ok = strings.Contains(lines[i], tt.want[i])
			}

			if !ok {
				t.Errorf("%s, %s: got %v, want %q:\n%s", tt.name, reporter, err, tt.want, out)
			}
		}
	}

	// A syntax error is never excusable, even if listed in the exceptions file.
	root := t.TempDir()
	write("migrations/001_bad.sql", up+"SELECT id FROM t WHERE;\n")(t, root)
	write("reviewed.txt", "migrations/001_bad.sql | syntax-error | SELECT id FROM t WHERE\n")(t, root)
	cmd := exec.CommandContext(t.Context(), "sh", script, "--exceptions", "reviewed.txt", "migrations")
	cmd.Dir = root
	cmd.Env = append(os.Environ(), "SKIP_HISTORY_CHECK=1", "SQUAWK_REPORTER=gcc")
	out, err := cmd.CombinedOutput()
	if err == nil || !strings.Contains(string(out), "error: syntax-error") {
		t.Errorf("syntax-error must not be excusable, got %v:\n%s", err, out)
	}
}

// TestSQLiteMigrations holds what --sqlite reports in a SQLite or D1 migration,
// with no squawk on the PATH, and what only looks like it.
func TestSQLiteMigrations(t *testing.T) {
	t.Parallel()

	const (
		table, column, rows = "sqlite-drop-table", "sqlite-drop-column", "all-rows"

		// drizzle-kit writes a rebuild like this one.
		rebuild = "PRAGMA foreign_keys=OFF;--> statement-breakpoint\n" +
			"CREATE TABLE `__new_users` (\n\t`id` integer PRIMARY KEY,\n\t`name` text DEFAULT ';' NOT NULL\n);\n--> statement-breakpoint\n" +
			"INSERT INTO `__new_users`(\"id\", \"name\") SELECT \"id\", \"name\" FROM `users`;--> statement-breakpoint\n" +
			"DROP TABLE `users`;--> statement-breakpoint\n" +
			"ALTER TABLE `__new_users` RENAME TO `users`;--> statement-breakpoint\nPRAGMA foreign_keys=ON;\n"

		copied = "CREATE TABLE n (id);\nINSERT INTO n SELECT id FROM users;\nDROP TABLE users;\nALTER TABLE n RENAME TO users;\n"
	)

	for _, tt := range []struct {
		name, sql string
		want      []string // the line and the rule of each finding
	}{
		{"a table", "DROP TABLE users;\n", []string{"1 " + table}},
		{"a table, if there", "drop table if exists main.users", []string{"1 " + table}},
		{"tables in every kind of quotes", "DROP TABLE `a`;\nDROP TABLE \"b\";\nDROP TABLE [c d];\nDROP TABLE 'e';\n", []string{"1 " + table, "2 " + table, "3 " + table, "4 " + table}},
		{"a table after a byte order mark", "\ufeffDROP TABLE users;\n", []string{"1 " + table}},
		{"tables with a breakpoint alone between them", "DROP TABLE a\n--> statement-breakpoint\nDROP TABLE b\n", []string{"1 " + table, "3 " + table}},
		{"a comment inside the statement", "/* one\ntwo */ DROP -- three\n  TABLE /* four */ users;\n", []string{"2 " + table}},
		{"a column", "ALTER TABLE users DROP COLUMN name;\n", []string{"1 " + column}},
		{"a column, with no COLUMN", "ALTER TABLE main.[my users] DROP `name`;\n", []string{"1 " + column}},
		{"every row deleted", "DELETE FROM users;\n", []string{"1 " + rows}},
		{"every row deleted, and returned", "DELETE FROM users RETURNING id;\n", []string{"1 " + rows}},
		{"every row updated", "UPDATE OR IGNORE users SET name = (SELECT n FROM old WHERE old.id = users.id);\n", []string{"1 " + rows}},
		{"every row, after a WITH", "WITH gone AS (SELECT id FROM old WHERE id > 1)\nDELETE FROM users;\n", []string{"1 " + rows}},
		{"a WHERE in a string, a name and a comment", "UPDATE users SET \"where\" = ' WHERE it''s'; -- WHERE id = 1\n", []string{"1 " + rows}},
		{"a string of two lines, then every row", "INSERT INTO notes VALUES ('one\n; two');\nDELETE FROM notes;\n", []string{"3 " + rows}},
		{"after a trigger", "CREATE TRIGGER t AFTER INSERT ON a BEGIN DELETE FROM b; END;\nDELETE FROM b;\n", []string{"2 " + rows}},
		{"before a Down section", "-- +goose Up\nDROP TABLE users;\n-- +goose Down\nDROP TABLE orders;\n", []string{"2 " + table}},
		{"Down inside block comment", "/*\n-- +goose Down\n*/\nDROP TABLE users;\n", []string{"4 " + table}},
		{"Down inside multiline string", "INSERT INTO notes VALUES ('\n-- +goose Down\n');\nDROP TABLE users;\n", []string{"4 " + table}},
		{"CTE named replace", "WITH replace AS (SELECT 1) DELETE FROM users;\n", []string{"1 " + rows}},
		{"TEMP table does not excuse main DROP TABLE", "CREATE TEMP TABLE users (id);\nDROP TABLE main.users;\n", []string{"2 " + table}},
		{"TEMP table dropped twice hits main", "CREATE TEMP TABLE users (id);\nDROP TABLE users;\nDROP TABLE users;\n", []string{"3 " + table}},
		{"copy from other schema does not excuse main DROP TABLE", "CREATE TABLE n (id);\nINSERT INTO n SELECT id FROM other.users;\nDROP TABLE users;\nALTER TABLE n RENAME TO users;\n", []string{"3 " + table}},
		{"PRAGMA foreign_keys OFF after BEGIN does not excuse rebuild", "BEGIN;\nPRAGMA foreign_keys = OFF;\nCREATE TABLE n (id);\nINSERT INTO n SELECT id FROM users;\nDROP TABLE users;\nALTER TABLE n RENAME TO users;\nCOMMIT;\n", []string{"5 " + table}},
		{"PRAGMA foreign_keys OFF after SAVEPOINT does not excuse rebuild", "SAVEPOINT x;\nPRAGMA foreign_keys = OFF;\n" + copied + "RELEASE x;\n", []string{"5 " + table}},
		{"PRAGMA foreign_keys OFF after an inner RELEASE does not excuse rebuild", "SAVEPOINT x;\nSAVEPOINT y;\nRELEASE SAVEPOINT Y;\nPRAGMA foreign_keys = OFF;\n" + copied + "RELEASE x;\n", []string{"7 " + table}},
		{"PRAGMA foreign_keys OFF after ROLLBACK TO does not excuse rebuild", "SAVEPOINT x;\nROLLBACK TRANSACTION TO SAVEPOINT x;\nPRAGMA foreign_keys = OFF;\n" + copied + "RELEASE x;\n", []string{"6 " + table}},
		{"PRAGMA foreign_keys OFF after a RELEASE inside BEGIN does not excuse rebuild", "BEGIN;\nSAVEPOINT x;\nRELEASE x;\nPRAGMA foreign_keys = OFF;\n" + copied + "COMMIT;\n", []string{"7 " + table}},
		{"PRAGMA foreign_keys OFF before SAVEPOINT excuses rebuild", "PRAGMA foreign_keys = OFF;\nSAVEPOINT x;\n" + copied + "RELEASE x;\nPRAGMA foreign_keys = ON;\n", nil},
		{"PRAGMA foreign_keys OFF after the last RELEASE excuses rebuild", "SAVEPOINT x;\nSAVEPOINT y;\nRELEASE x;\nPRAGMA foreign_keys = OFF;\n" + copied, nil},
		{"PRAGMA foreign_keys OFF before BEGIN excuses rebuild", "PRAGMA foreign_keys = OFF;\nBEGIN;\nCREATE TABLE n (id);\nINSERT INTO n SELECT id FROM users;\nDROP TABLE users;\nALTER TABLE n RENAME TO users;\nCOMMIT;\nPRAGMA foreign_keys = ON;\n", nil},
		{"PRAGMA defer_foreign_keys ON does not excuse rebuild", "PRAGMA defer_foreign_keys = ON;\n" + copied, []string{"4 " + table}},
		{"PRAGMA defer_foreign_keys ON before BEGIN does not excuse rebuild", "PRAGMA defer_foreign_keys = ON;\nBEGIN;\n" + copied + "COMMIT;\n", []string{"5 " + table}},
		{"PRAGMA defer_foreign_keys = ON after BEGIN does not excuse rebuild", "BEGIN;\nPRAGMA defer_foreign_keys = ON;\n" + copied + "COMMIT;\n", []string{"5 " + table}},
		{"PRAGMA defer_foreign_keys = 1 after BEGIN does not excuse rebuild", "BEGIN;\nPRAGMA defer_foreign_keys = 1;\n" + copied + "COMMIT;\n", []string{"5 " + table}},
		{"PRAGMA defer_foreign_keys = true after BEGIN does not excuse rebuild", "BEGIN;\nPRAGMA defer_foreign_keys = true;\n" + copied + "COMMIT;\n", []string{"5 " + table}},
		{"PRAGMA defer_foreign_keys = yes after BEGIN does not excuse rebuild", "BEGIN;\nPRAGMA defer_foreign_keys = yes;\n" + copied + "COMMIT;\n", []string{"5 " + table}},
		{"PRAGMA defer_foreign_keys(ON) after BEGIN does not excuse rebuild", "BEGIN;\nPRAGMA defer_foreign_keys(ON);\n" + copied + "COMMIT;\n", []string{"5 " + table}},
		{"PRAGMA main.defer_foreign_keys = ON after BEGIN does not excuse rebuild", "BEGIN;\nPRAGMA main.defer_foreign_keys = ON;\n" + copied + "COMMIT;\n", []string{"5 " + table}},
		{"PRAGMA main.defer_foreign_keys(yes) after BEGIN does not excuse rebuild", "BEGIN;\nPRAGMA main.defer_foreign_keys(yes);\n" + copied + "COMMIT;\n", []string{"5 " + table}},
		{"PRAGMA defer_foreign_keys ON after foreign_keys is ON again does not excuse rebuild", "PRAGMA foreign_keys = OFF;\nPRAGMA foreign_keys = ON;\nBEGIN;\nPRAGMA defer_foreign_keys = ON;\n" + copied + "COMMIT;\n", []string{"7 " + table}},
		{"PRAGMA defer_foreign_keys ON lasts past an inner RELEASE", "SAVEPOINT x;\nSAVEPOINT y;\nPRAGMA defer_foreign_keys = ON;\nRELEASE y;\n" + copied + "RELEASE x;\n", []string{"7 " + table}},
		{"PRAGMA defer_foreign_keys ON lasts past ROLLBACK TO", "BEGIN;\nSAVEPOINT x;\nPRAGMA defer_foreign_keys = ON;\nROLLBACK TO x;\n" + copied + "COMMIT;\n", []string{"7 " + table}},
		{"PRAGMA defer_foreign_keys = 2 does not excuse rebuild", "PRAGMA defer_foreign_keys = 2;\n" + copied, []string{"4 " + table}},
		{"PRAGMA defer_foreign_keys = 01 does not excuse rebuild", "PRAGMA defer_foreign_keys = 01;\n" + copied, []string{"4 " + table}},
		{"PRAGMA foreign_keys = 2 turns foreign_keys back on", "PRAGMA foreign_keys = OFF;\nPRAGMA foreign_keys = 2;\nBEGIN;\nPRAGMA defer_foreign_keys = ON;\n" + copied + "COMMIT;\n", []string{"7 " + table}},
		{"PRAGMA foreign_keys OFF outside and inside BEGIN excuses rebuild", "PRAGMA foreign_keys = OFF;\nBEGIN;\nPRAGMA foreign_keys = OFF;\n" + copied + "COMMIT;\nPRAGMA foreign_keys = ON;\n", nil},
		{"Prisma shape foreign_keys OFF then defer_foreign_keys ON excuses rebuild", "PRAGMA foreign_keys = OFF;\nPRAGMA defer_foreign_keys = ON;\n" + copied + "PRAGMA foreign_keys = ON;\nPRAGMA defer_foreign_keys = OFF;\n", nil},
		{"PRAGMA foreign_keys OFF before BEGIN excuses rebuild with defer_foreign_keys", "PRAGMA foreign_keys = OFF;\nBEGIN;\nPRAGMA defer_foreign_keys = ON;\n" + copied + "COMMIT;\nPRAGMA foreign_keys = ON;\n", nil},
		{"PRAGMA foreign_keys(0) after defer_foreign_keys excuses rebuild", "PRAGMA defer_foreign_keys = ON;\nPRAGMA main.foreign_keys(0);\n" + copied, nil},
		{"PRAGMA foreign_keys ON after BEGIN does nothing", "PRAGMA foreign_keys = OFF;\nBEGIN;\nPRAGMA foreign_keys = ON;\nPRAGMA defer_foreign_keys = ON;\n" + copied + "COMMIT;\n", nil},
		{"PRAGMA defer_foreign_keys OFF again excuses rebuild", "PRAGMA defer_foreign_keys = ON;\nPRAGMA defer_foreign_keys = OFF;\n" + copied, nil},
		{"PRAGMA defer_foreign_keys ends with COMMIT", "BEGIN;\nPRAGMA defer_foreign_keys = ON;\nCOMMIT;\n" + copied, nil},
		{"PRAGMA defer_foreign_keys ends with ROLLBACK", "BEGIN;\nPRAGMA defer_foreign_keys = ON;\nROLLBACK;\n" + copied, nil},
		{"PRAGMA defer_foreign_keys ends with RELEASE x", "SAVEPOINT x;\nPRAGMA defer_foreign_keys = ON;\nRELEASE x;\n" + copied, nil},
		{"rebuild with CREATE TABLE AS SELECT", "CREATE TABLE n AS SELECT id FROM users;\nDROP TABLE users;\nALTER TABLE n RENAME TO users;\n", nil},
		{"rebuild with comma join", "CREATE TABLE n (id);\nINSERT INTO n SELECT u.id FROM a, users u;\nDROP TABLE users;\nALTER TABLE n RENAME TO users;\n", nil},
		{"rebuild with main-qualified copy and drop", "CREATE TABLE n (id);\nINSERT INTO n SELECT id FROM main.users;\nDROP TABLE main.users;\nALTER TABLE n RENAME TO users;\n", nil},

		{"a rebuild", rebuild, nil},
		{"two rebuilds, of one table", rebuild + rebuild, nil},
		{"a rebuild in other quotes and cases", "CREATE TABLE IF NOT EXISTS \"New Users\" (id);\nINSERT OR IGNORE INTO [new users] SELECT u.id FROM main.Users AS u;\nDROP TABLE IF EXISTS USERS;\nALTER TABLE 'NEW USERS' RENAME TO users;\n", nil},
		{"a rebuild from a joined table", "CREATE TABLE n (id);\nINSERT INTO n WITH x AS (SELECT o.id FROM a JOIN users o) SELECT id FROM x;\nDROP TABLE users;\nALTER TABLE n RENAME TO users;\n", nil},
		{"a rebuild that copies nothing", strings.Replace(rebuild, "INSERT INTO `__new_users`(\"id\", \"name\") SELECT \"id\", \"name\" FROM `users`;", "", 1), []string{"8 " + table}},
		{"a rebuild that copies another table", strings.Replace(rebuild, "FROM `users`", "FROM `admins`", 1), []string{"8 " + table}},
		{"a rebuild that copies too late", "CREATE TABLE n (id);\nDROP TABLE users;\nINSERT INTO n SELECT id FROM users;\nALTER TABLE n RENAME TO users;\n", []string{"2 " + table}},
		{"a rebuild with no rename", strings.Replace(rebuild, "ALTER TABLE `__new_users` RENAME TO `users`;", "", 1), []string{"8 " + table}},
		{"a rebuild under another name", strings.Replace(rebuild, "RENAME TO `users`", "RENAME TO `members`", 1), []string{"8 " + table}},
		{"a rebuild, then one that copies nothing", rebuild + "CREATE TABLE __new_users (id);\nDROP TABLE users;\nALTER TABLE __new_users RENAME TO users;\n", []string{"12 " + table}},
		{"a rebuild, and another table", rebuild + "DROP TABLE orders;\n", []string{"11 " + table}},

		{"a table of this migration", "CREATE TEMP TABLE t AS SELECT id FROM users;\nDROP TABLE t;\n", nil},
		{"a table that may be older than this migration", "CREATE TABLE IF NOT EXISTS t (id);\nDROP TABLE t;\n", []string{"2 " + table}},
		{"some rows", "DELETE FROM users WHERE id = 1;\nUPDATE users SET a = 1 FROM b WHERE b.id = users.id;\nWITH x AS (SELECT 1) UPDATE users SET a = 1 WHERE true;\n", nil},
		{"an upsert, and what a foreign key does", "INSERT INTO a (id) VALUES (1) ON CONFLICT DO UPDATE SET id = 2;\nCREATE TABLE b (a REFERENCES a ON DELETE CASCADE ON UPDATE CASCADE);\nREPLACE INTO a VALUES (1);\n", nil},
		{"a constraint", "ALTER TABLE a DROP CONSTRAINT positive;\nALTER TABLE a ALTER COLUMN b DROP NOT NULL;\nALTER TABLE a RENAME COLUMN b TO c;\nDROP INDEX i;\nDROP VIEW v;\nDROP TRIGGER t;\n", nil},
		{"strings", "INSERT INTO notes VALUES ('DROP TABLE users; DELETE FROM users;'), ('it''s; DROP TABLE a;');\nINSERT INTO notes VALUES (x'00', '\nDROP TABLE users;\n');\n", nil},
		{"comments", "-- DROP TABLE users;\n/* DELETE FROM users;\nDROP TABLE users; */\nSELECT 1; -- it's; DELETE FROM users;\n", nil},
		{"quoted names", "ALTER TABLE \"a; DROP TABLE b;\" ADD COLUMN `drop column` text;\nCREATE TABLE [delete from users;] (\"a\"\"; DROP TABLE b;\");\n", nil},
		{"a trigger", "CREATE TEMP TRIGGER IF NOT EXISTS t AFTER DELETE ON a BEGIN\n  UPDATE b SET n = CASE n WHEN 1 THEN 0 END;\n  DELETE FROM c;\nEND;\nDELETE FROM a WHERE id = 1;\n", nil},
		{"a Down section alone", "-- +goose Up\nCREATE TABLE a (id);\n-- +goose Down\nDROP TABLE b;\nDELETE FROM b;\n", nil},
		{"lines that end as on Windows", "-- +goose Up\r\nCREATE TABLE a (id);\r\n-- +goose Down\r\nDROP TABLE a;\r\n", nil},
		{"an empty file", "", nil},
	} {
		root := t.TempDir()
		write("migrations/0001_a.sql", tt.sql)(t, root)

		out, err := sqliteScript(t, root, "SKIP_HISTORY_CHECK=1", "--sqlite", "migrations")

		var got []string
		for line := range strings.Lines(out) {
			place, _ := strings.CutPrefix(line, "migrations/0001_a.sql:")
			at, rest, _ := strings.Cut(place, ": ")
			rule, _, _ := strings.Cut(rest, ": ")
			got = append(got, at+" "+rule)
		}

		if (err != nil) != (len(tt.want) > 0) || !slices.Equal(got, tt.want) {
			t.Errorf("%s: got %v, %q, want %q:\n%s", tt.name, err, got, tt.want, out)
		}
	}
}

// TestSQLiteLongLines holds that a long line, such as a seed's, takes no
// minutes, and that a token reads the same wherever in the line it starts.
func TestSQLiteLongLines(t *testing.T) {
	t.Parallel()

	const statements = 600

	var sql strings.Builder

	sql.WriteString("INSERT INTO a VALUES (0, 'x')" + strings.Repeat(", (1, 'abc', 2.5, NULL)", 1000) + ";")

	for i := range statements {
		sql.WriteString("SELECT '" + strings.Repeat("x", i) + "''; DROP TABLE b;' /* DROP TABLE c; **/, \"d\"\"; DROP TABLE d;\"; DELETE FROM a;")
	}

	root := t.TempDir()
	write("migrations/0001_a.sql", sql.String())(t, root)

	start := time.Now()
	out, err := sqliteScript(t, root, "SKIP_HISTORY_CHECK=1", "--sqlite", "migrations")

	if got := strings.Count(out, "migrations/0001_a.sql:1: all-rows: "); err == nil || got != statements || strings.Count(out, "\n") != statements {
		t.Errorf("got %v and %d of %d findings", err, got, statements)
	}

	if took := time.Since(start); took > 30*time.Second {
		t.Errorf("a line of %d bytes took %v", sql.Len(), took)
	}
}

// TestSQLiteHistory holds that --sqlite checks the history as well, reads the
// migrations that are not merged yet, and takes the exceptions somebody reviewed.
func TestSQLiteHistory(t *testing.T) {
	t.Parallel()

	const (
		entry  = "svc/migrations/10_c.sql | sqlite-drop-table | DROP TABLE `a`\n"
		merged = "svc/migrations/9_b.sql | sqlite-drop-table | DROP TABLE `old`\n"
		drop   = "-- Nobody reads it.\nDROP TABLE\n  `a`;\n"
	)

	for _, tt := range []struct {
		name   string
		change func(*testing.T, string)
		args   []string
		env    string
		want   string // a part of the output when the script fails, "" when it passes
	}{
		{name: "a merged migration", args: []string{"--sqlite"}},
		{name: "a merged migration, with no history to tell", args: []string{"--sqlite"}, env: "SKIP_HISTORY_CHECK=1", want: "svc/migrations/9_b.sql:1: sqlite-drop-table: "},
		{name: "a new one", args: []string{"--sqlite"}, change: write("svc/migrations/10_c.sql", drop), want: "svc/migrations/10_c.sql:2: sqlite-drop-table: "},
		{name: "a new one, by variable", env: "SQLITE_MIGRATIONS=1", change: write("svc/migrations/10_c.sql", drop), want: "svc/migrations/10_c.sql:2: sqlite-drop-table: "},
		{name: "a new one, with --history-only too", args: []string{"--history-only", "--sqlite"}, change: write("svc/migrations/10_c.sql", drop), want: "svc/migrations/10_c.sql:2: sqlite-drop-table: "},
		{name: "a new one, with --history-only alone", args: []string{"--history-only"}, change: write("svc/migrations/10_c.sql", drop)},
		{name: "a merged one, edited", args: []string{"--sqlite"}, change: write("svc/migrations/9_b.sql", "SELECT 1;\n"), want: "svc/migrations/9_b.sql: modified"},
		{name: "an older version", args: []string{"--sqlite"}, change: write("svc/migrations/7_a.sql", "SELECT 1;\n"), want: "sorts before or equal to"},
		{name: "reviewed", args: []string{"--sqlite", "--exceptions", "reviewed.txt"}, change: all(write("svc/migrations/10_c.sql", drop), write("reviewed.txt", "# Reviewed.\n"+merged+entry))},
		{name: "reviewed, and one more", args: []string{"--sqlite", "--exceptions", "reviewed.txt"}, change: all(write("svc/migrations/10_c.sql", drop+"DROP TABLE b;\n"), write("reviewed.txt", entry)), want: "svc/migrations/10_c.sql:4: sqlite-drop-table: "},
		{name: "reviewed under another rule", args: []string{"--sqlite", "--exceptions", "reviewed.txt"}, change: all(write("svc/migrations/10_c.sql", drop), write("reviewed.txt", strings.Replace(entry, "sqlite-drop-table", "all-rows", 1))), want: "reviewed.txt:1: this exception names no finding"},
		{name: "reviewed, and gone", args: []string{"--sqlite", "--exceptions", "reviewed.txt"}, change: all(write("svc/migrations/10_c.sql", "SELECT 1;\n"), write("reviewed.txt", entry)), want: "reviewed.txt:1: this exception names no finding"},
	} {
		root := historyRepo(t, "CREATE TABLE `a` (`id` integer PRIMARY KEY);\n", "DROP TABLE `old`;\n")
		if tt.change != nil {
			tt.change(t, root)
		}

		out, err := sqliteScript(t, root, tt.env, append(slices.Clone(tt.args), "svc/migrations")...)
		if (err != nil) != (tt.want != "") || !strings.Contains(out, tt.want) {
			t.Errorf("%s: got %v, want %q:\n%s", tt.name, err, tt.want, out)
		}
	}
}

// sqliteScript runs scripts/check-migrations.sh in root with the system's own
// tools alone, so with no squawk.
func sqliteScript(t *testing.T, root, env string, args ...string) (string, error) {
	t.Helper()

	return scriptIn(t, root, []string{"PATH=/usr/bin:/bin", "BASE_REF=origin/main", env}, args...)
}

// scriptIn runs scripts/check-migrations.sh in root with the variables added to
// the test's own, and returns what it printed.
func scriptIn(t *testing.T, root string, env []string, args ...string) (string, error) {
	t.Helper()

	script, err := filepath.Abs(filepath.Join("scripts", "check-migrations.sh"))
	if err != nil {
		t.Fatal(err)
	}

	cmd := exec.CommandContext(t.Context(), "sh", append([]string{script}, args...)...)
	cmd.Dir = root
	cmd.Env = append(os.Environ(), env...)

	out, err := cmd.CombinedOutput()

	var exit *exec.ExitError
	if err != nil && !errors.As(err, &exit) {
		t.Fatalf("check-migrations.sh: %v", err)
	}

	return string(out), err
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

// all makes each change in turn.
func all(changes ...func(*testing.T, string)) func(*testing.T, string) {
	return func(t *testing.T, root string) {
		t.Helper()

		for _, change := range changes {
			change(t, root)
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
