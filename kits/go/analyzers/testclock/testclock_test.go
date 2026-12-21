package testclock_test

import (
	"os"
	"path/filepath"
	"testing"

	"golang.org/x/tools/go/analysis/analysistest"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/testclock"
)

func TestAnalyzer(t *testing.T) {
	t.Parallel()

	analysistest.Run(t, analysistest.TestData(), testclock.Analyzer, "a", "a/integration", "test/e2e/apps")
}

// TestModulePath checks that a module whose own path holds e2e is still
// unit-tested, while its integration folder is skipped. Its go.mod is stored
// as go.mod.test: a folder with a go.mod is left out of this module's zip.
func TestModulePath(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	if err := os.CopyFS(dir, os.DirFS(filepath.Join(analysistest.TestData(), "e2emod"))); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(filepath.Join(dir, "go.mod.test"), filepath.Join(dir, "go.mod")); err != nil {
		t.Fatal(err)
	}

	analysistest.Run(t, dir, testclock.Analyzer, "./...")
}
