package httperrortext_test

import (
	"fmt"
	"testing"

	"golang.org/x/tools/go/analysis/analysistest"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/httperrortext"
)

func TestAnalyzer(t *testing.T) {
	t.Parallel()

	analysistest.Run(t, analysistest.TestData(), httperrortext.Analyzer, "a")
}

// TestCLI checks that a cli may tell its own user what failed, and that the
// same package is reported in any other project, also one that names no role.
func TestCLI(t *testing.T) {
	t.Setenv(analyzers.RoleEnv, "cli")
	analysistest.Run(t, analysistest.TestData(), httperrortext.Analyzer, "owner")

	for _, role := range []string{"service", "library", ""} {
		t.Setenv(analyzers.RoleEnv, role)

		var found errors
		analysistest.Run(&found, analysistest.TestData(), httperrortext.Analyzer, "owner")

		if len(found) != 1 {
			t.Errorf("role %q: %q, want one report", role, found)
		}
	}
}

// errors collects what analysistest reports, for a run that must fail.
type errors []string

func (e *errors) Errorf(format string, args ...any) { *e = append(*e, fmt.Sprintf(format, args...)) }
