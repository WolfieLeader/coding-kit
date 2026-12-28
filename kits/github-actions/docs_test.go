package githubactions

import (
	"slices"
	"testing"

	"github.com/WolfieLeader/coding-kit/internal/ruledocs"
)

// TestDocs: each bad example of RULES.md is reported by its own check alone,
// and no good one is.
func TestDocs(t *testing.T) {
	t.Parallel()

	var checks []string
	for _, r := range load(t).Own {
		checks = append(checks, r.Name)
	}

	for _, e := range ruledocs.Read(t, checks, map[string]string{"yaml": ".github/workflows/ci.yml"}) {
		t.Run(e.Name, func(t *testing.T) {
			t.Parallel()

			dir := t.TempDir()

			// The Renovate example shows only its settings. Give the checker a workflow too.
			if _, ok := e.Files["renovate.json"]; ok {
				e.Files[".github/workflows/check.yml"] = "jobs:\n  test:\n    timeout-minutes: 5\n"
			}

			e.Write(t, dir)

			var got []string
			for _, f := range checkWorkflows(t, dir) {
				got = append(got, f.rule)
			}

			// Both sides of a difference are reported.
			if got = slices.Compact(got); !slices.Equal(got, e.Want) {
				t.Errorf("got %v, want %v", got, e.Want)
			}
		})
	}
}
