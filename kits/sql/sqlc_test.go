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

	want := []string{"BlockCommentDelete", "CommentWhere", "CommentedDelete", "DeactivateAll", "DeleteAll", "InlineCommentWhere", "StringWhere"}
	if !slices.Equal(flagged, want) {
		t.Errorf("write-needs-where reported %v, want %v", flagged, want)
	}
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
