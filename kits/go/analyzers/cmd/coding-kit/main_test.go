package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"golang.org/x/tools/go/analysis"
)

const asCommand = "CODING_KIT_TEST_AS_COMMAND"

// TestMain runs the command itself when a test starts this binary again, and when the command does for a unit.
func TestMain(m *testing.M) {
	switch as := os.Getenv(asCommand); {
	case as == asChecker:
		checker()
	case as != "", strings.HasSuffix(os.Args[len(os.Args)-1], ".cfg"):
		main()
	default:
		m.Run()
	}
}

func TestReportsNameTheirAnalyzer(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	for name, text := range map[string]string{
		"go.mod": "module example.com/app\n\ngo 1.27\n",
		"app.go": `package app

import (
	"context"
	"database/sql"
	"time"
)

func Run(ctx context.Context, db *sql.DB, texts map[string]string) (sql.Result, error) {
	return db.ExecContext(ctx, texts["users"])
}

func Same(a, b time.Time) bool { return !(a != b) }
`,
	} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}

	cmd := exec.CommandContext(t.Context(), self, "-sqltext.strict", "./...")
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), asCommand+"=1", "GOWORK=off")

	out, err := cmd.CombinedOutput()
	if exit, ok := errors.AsType[*exec.ExitError](err); !ok || exit.ExitCode() != 3 { // 3: it has reports
		t.Fatalf("coding-kit: %v\n%s", err, out)
	}

	lines := strings.Split(strings.TrimSpace(string(out)), "\n")
	slices.Sort(lines)

	want := []string{"(sqltext)", "(timeequal)"}
	if len(lines) != len(want) {
		t.Fatalf("got %d reports, want %d:\n%s", len(lines), len(want), out)
	}

	for i, line := range lines {
		if !strings.HasSuffix(line, " "+want[i]) || strings.Count(line, want[i]) != 1 {
			t.Errorf("%q doesn't end in one %s", line, want[i])
		}
	}
}

func TestNamedAddsItsNameOnce(t *testing.T) {
	t.Parallel()

	original := &analysis.Analyzer{Name: "example", Run: func(pass *analysis.Pass) (any, error) {
		pass.Report(analysis.Diagnostic{Message: "close it"})

		return nil, nil
	}}

	for _, tt := range []struct {
		analyzer *analysis.Analyzer
		want     string
	}{
		{original, "close it"},
		{named(original), "close it (example)"},
		{named(named(original)), "close it (example)"},
	} {
		var got []string

		pass := &analysis.Pass{Report: func(d analysis.Diagnostic) { got = append(got, d.Message) }}
		if _, err := tt.analyzer.Run(pass); err != nil {
			t.Fatal(err)
		}

		if !slices.Equal(got, []string{tt.want}) {
			t.Errorf("got %q, want %q", got, tt.want)
		}
	}
}
