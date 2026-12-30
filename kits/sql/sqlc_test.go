package sql

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// TestSqlcVetTemplate runs `sqlc vet` with templates/sqlc.yaml on the queries in
// testdata/sqlc and checks which ones its rules report.
func TestSqlcVetTemplate(t *testing.T) {
	t.Parallel()

	if _, err := exec.LookPath("sqlc"); err != nil {
		t.Fatalf("sqlc is not installed (kits/repo/tools/tools.tsv pins it): %v", err)
	}

	dir := t.TempDir()
	copyFile(t, "templates/sqlc.yaml", filepath.Join(dir, "sqlc.yaml"))
	for _, sub := range []string{"migrations", "queries"} {
		files, err := filepath.Glob(filepath.Join("testdata", "sqlc", sub, "*.sql"))
		if err != nil || len(files) == 0 {
			t.Fatalf("no fixtures in testdata/sqlc/%s: %v", sub, err)
		}
		if err := os.Mkdir(filepath.Join(dir, sub), 0o750); err != nil {
			t.Fatal(err)
		}
		for _, f := range files {
			copyFile(t, f, filepath.Join(dir, sub, filepath.Base(f)))
		}
	}

	flagged := vet(t, dir)

	want := []string{
		"BlockCommentDelete", "CommentWhere", "CommentedDelete",
		"CteCommentTooDeepDelete", "CteDataModifyingDelete", "CteDeleteAll",
		"CteDeleteAllAfterDeepComment", "CteDeleteAllAfterDollarTag",
		"CteDeleteAllAfterExponent", "CteUpdateAll",
		"DeactivateAll", "DeepCommentWhere", "DeleteAll",
		"DollarStringWhere", "DollarTagHoldsDollarWhere", "DollarTagWhere",
		"EscapeStringDoubledQuoteWhere", "EscapeStringWhere", "IdentifierDollarWhere",
		"InlineCommentWhere", "NestedBlockCommentWhere", "OperatorCommentWhere",
		"StringWhere",
	}
	if !slices.Equal(flagged, want) {
		t.Errorf("write-needs-where reported %v, want %v", flagged, want)
	}
}

// TestSqlcSyntax holds decision 12 of README.md: files that sqlc reads may use PostgreSQL 18's syntax, and not 19's.
func TestSqlcSyntax(t *testing.T) {
	t.Parallel()

	const (
		table = "CREATE TABLE users (id bigint PRIMARY KEY, name text NOT NULL);"
		read  = "-- name: Read :many\nSELECT 1::bigint AS one FROM users;"
	)

	for _, test := range []struct{ name, schema, query, refused string }{
		{name: "RETURNING OLD/NEW", schema: table, query: "-- name: Rename :one\n" +
			"UPDATE users SET name = $2 WHERE id = $1 RETURNING OLD.name AS old_name, NEW.name AS new_name;"},
		{name: "VIRTUAL", query: read, schema: "CREATE TABLE users (price bigint, cents bigint GENERATED ALWAYS AS (price * 100) VIRTUAL);"},
		{name: "NOT NULL NOT VALID", query: read, schema: "CREATE TABLE users (bio text);" +
			"ALTER TABLE users ADD CONSTRAINT bio_nn NOT NULL bio NOT VALID; ALTER TABLE users VALIDATE CONSTRAINT bio_nn;"},
		{name: "WITHOUT OVERLAPS and PERIOD", query: read, schema: "CREATE TABLE users (id bigint, during tstzrange, PRIMARY KEY (id, during WITHOUT OVERLAPS));" +
			"CREATE TABLE stays (id bigint, during tstzrange, FOREIGN KEY (id, PERIOD during) REFERENCES users (id, PERIOD during));"},
		{name: "ON CONFLICT DO SELECT", schema: table, refused: `syntax error at or near "SELECT"`, query: "-- name: Add :one\n" +
			"INSERT INTO users (id, name) VALUES ($1, $2) ON CONFLICT (id) DO SELECT RETURNING id;"},
		{name: "REPACK", schema: table + "REPACK users;", query: read, refused: `syntax error at or near "REPACK"`},
	} {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			out, err := sqlc(t, sqlcProject(t, test.schema, test.query), "compile")
			if test.refused == "" && err != nil {
				t.Errorf("sqlc refused PostgreSQL 18 syntax: %v\n%s", err, out)
			}
			if test.refused != "" && (err == nil || !strings.Contains(out, test.refused)) {
				t.Errorf("sqlc said %q (%v), want %q", out, err, test.refused)
			}
		})
	}
}

// TestSqlcReturningOldNew checks the Go types of the values before and after a write. An INSERT that meets no
// conflict has no row before it, so its OLD columns are NULL, and a Go string there fails when the query runs.
func TestSqlcReturningOldNew(t *testing.T) {
	t.Parallel()

	dir := sqlcProject(t, "CREATE TABLE users (id bigint PRIMARY KEY, name text NOT NULL);", `
-- name: Rename :one
UPDATE users SET name = $2 WHERE id = $1 RETURNING OLD.name AS old_name, NEW.name AS new_name;

-- name: Upsert :one
INSERT INTO users (id, name) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET name = excluded.name
RETURNING OLD.name AS old_name, NEW.name AS new_name;
`)
	if out, err := sqlc(t, dir, "generate"); err != nil {
		t.Fatalf("sqlc generate: %v\n%s", err, out)
	}

	code, err := os.ReadFile(filepath.Join(dir, "internal", "db", "users.sql.go"))
	if err != nil {
		t.Fatal(err)
	}

	got := strings.Join(strings.Fields(string(code)), " ")
	for _, want := range []string{
		"type RenameRow struct { OldName string NewName string }",
		"type UpsertRow struct { OldName pgtype.Text NewName string }",
	} {
		if !strings.Contains(got, want) {
			t.Errorf("sqlc generate wrote no %q:\n%s", want, code)
		}
	}
}

// sqlcProject writes a folder with the kit's sqlc.yaml, one migration and one file of queries.
func sqlcProject(t *testing.T, schema, queries string) string {
	t.Helper()

	dir := t.TempDir()
	copyFile(t, "templates/sqlc.yaml", filepath.Join(dir, "sqlc.yaml"))
	for file, text := range map[string]string{"migrations/001_users.sql": schema, "queries/users.sql": queries} {
		path := filepath.Join(dir, filepath.FromSlash(file))
		if err := os.Mkdir(filepath.Dir(path), 0o750); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	return dir
}

// sqlc runs one of its commands in dir and returns what it printed.
func sqlc(t *testing.T, dir, command string) (string, error) {
	t.Helper()

	cmd := exec.CommandContext(t.Context(), "sqlc", command)
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()

	return string(out), err
}

// vet runs `sqlc vet` in dir and returns the names of the queries that
// write-needs-where reports, sorted.
func vet(t *testing.T, dir string) []string {
	t.Helper()

	cmd := exec.CommandContext(t.Context(), "sqlc", "vet")
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()

	var exit *exec.ExitError
	if err != nil && !errors.As(err, &exit) {
		t.Fatalf("sqlc vet: %v", err)
	}

	// Each finding reads "users.sql: <query name>: <rule>: <message>".
	var flagged []string
	for line := range strings.Lines(string(out)) {
		parts := strings.SplitN(line, ": ", 4)
		if len(parts) != 4 || parts[2] != "write-needs-where" {
			t.Fatalf("sqlc vet printed an unexpected line: %q\n%s", line, out)
		}
		flagged = append(flagged, parts[1])
	}
	slices.Sort(flagged)

	return flagged
}

func copyFile(t *testing.T, from, to string) {
	t.Helper()

	data, err := os.ReadFile(from)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(to, data, 0o600); err != nil {
		t.Fatal(err)
	}
}
