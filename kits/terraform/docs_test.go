package terraform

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
	for _, c := range built(t).Checks {
		checks = append(checks, c.ID)
	}

	for _, e := range ruledocs.Read(t, checks, map[string]string{"hcl": "main.tf"}) {
		t.Run(e.Name, func(t *testing.T) {
			t.Parallel()

			// The clean state example shows only the ignore file. Give the checker a module too.
			if _, ok := e.Files[".gitignore"]; ok {
				e.Files["main.tf"] = "terraform {}\n"
			}

			var got []string
			for _, f := range checkTerraform(t, project(t, e.Files), "--engine=tofu") {
				got = append(got, f.rule)
			}

			if !slices.Equal(got, e.Want) {
				t.Errorf("got %v, want %v", got, e.Want)
			}
		})
	}
}
