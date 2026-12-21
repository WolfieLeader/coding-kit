package testclock_test

import (
	"path/filepath"
	"testing"

	"golang.org/x/tools/go/analysis/analysistest"

	"github.com/WolfieLeader/coding-kit/go/vet/testclock"
)

func TestAnalyzer(t *testing.T) {
	t.Parallel()

	analysistest.Run(t, analysistest.TestData(), testclock.Analyzer, "a", "a/integration", "test/e2e/apps")
}

// TestModulePath checks that a module whose own path holds e2e is still
// unit-tested, while its integration folder is skipped.
func TestModulePath(t *testing.T) {
	t.Parallel()

	analysistest.Run(t, filepath.Join(analysistest.TestData(), "e2emod"), testclock.Analyzer, "./...")
}
