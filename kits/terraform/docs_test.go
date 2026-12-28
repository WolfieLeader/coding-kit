package terraform

import (
	"os"
	"regexp"
	"slices"
	"strings"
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

// TestSeverities: each check's section says how bad one mistake is, on the
// scale of kits/README.md.
func TestSeverities(t *testing.T) {
	t.Parallel()

	data, err := os.ReadFile("RULES.md")
	if err != nil {
		t.Fatal(err)
	}

	severity := regexp.MustCompile(`^\n\*\*Severity:\*\* (?:🔴 Critical|🟠 High|🟡 Medium|⚪ Low)\n`)

	for _, c := range built(t).Checks {
		_, section, _ := strings.Cut(string(data), "\n## "+c.ID+"\n")
		if !severity.MatchString(section) {
			t.Errorf("RULES.md#%s does not start with its severity", c.ID)
		}
	}
}
