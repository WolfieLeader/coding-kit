package analyzers_test

import (
	"os"
	"path/filepath"
	"testing"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/analysistest"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers"
)

// TestStrangeCode holds every analyzer to one thing on code that few people write: it gets through.
func TestStrangeCode(t *testing.T) {
	t.Parallel()

	gopath := t.TempDir()
	copyStubs(t, gopath)
	if err := os.CopyFS(filepath.Join(gopath, "src", "strange"), os.DirFS("testdata/strange")); err != nil {
		t.Fatal(err)
	}

	all := &analysis.Analyzer{
		Name:     "all",
		Doc:      "run every analyzer on one loaded package",
		Requires: analyzers.All(),
		Run:      func(*analysis.Pass) (any, error) { return nil, nil },
	}
	analysistest.Run(t, gopath, all, "strange")
}
