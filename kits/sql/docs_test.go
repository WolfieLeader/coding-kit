package sql

import (
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/WolfieLeader/coding-kit/internal/ruledocs"
)

// TestDocs: each bad example of RULES.md is reported by its own check alone,
// and no good one is.
func TestDocs(t *testing.T) {
	t.Parallel()

	const (
		file    = "00001_example.sql"
		vetRule = "write-needs-where"
	)

	k := load(t)
	checks := append(Named(k.Own, stateOn), vetRule)

	for _, e := range ruledocs.Read(t, checks, map[string]string{"sql": file}) {
		t.Run(e.Name, func(t *testing.T) {
			t.Parallel()

			if e.Rule == vetRule {
				if got := vetExample(t, e.Files[file]); len(got) != len(e.Want) {
					t.Errorf("sqlc vet reports %v, want %d", got, len(e.Want))
				}

				return
			}

			postgres := ""
			if strings.Contains(e.Files[file], "PG_VERSION=19.0") {
				postgres = "19"
			}

			var args []string
			if strings.HasPrefix(e.Rule, "sqlite-") {
				args = []string{"--sqlite"}
			}

			if got := runScript(t, postgres, e.Files, args...); !slices.Equal(got, e.Want) {
				t.Errorf("got %v, want %v", got, e.Want)
			}
		})
	}
}

// vetExample runs `sqlc vet` over the queries.
func vetExample(t *testing.T, queries string) []string {
	t.Helper()

	dir := t.TempDir()
	copyFile(t, "templates/sqlc.yaml", filepath.Join(dir, "sqlc.yaml"))
	ruledocs.Example{Files: map[string]string{
		"migrations/00001_users.sql": "-- +goose Up\nCREATE TABLE users (id bigint PRIMARY KEY, active boolean NOT NULL);\n",
		"queries/users.sql":          queries,
	}}.Write(t, dir)

	return vet(t, dir)
}
