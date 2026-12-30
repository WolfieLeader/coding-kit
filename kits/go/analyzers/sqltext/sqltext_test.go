package sqltext

import (
	"path/filepath"
	"testing"

	"golang.org/x/tools/go/analysis/analysistest"
)

func TestAnalyzer(t *testing.T) {
	t.Parallel()

	analysistest.Run(t, analysistest.TestData(), Analyzer, "a", "clickhouse", "places", "store")
}

func TestLibrary(t *testing.T) {
	t.Parallel()

	analysistest.Run(t, filepath.Join(analysistest.TestData(), "library"), Analyzer, ".")
}

func TestStrict(t *testing.T) {
	t.Parallel()

	a := newAnalyzer()
	if err := a.Flags.Set("strict", "true"); err != nil {
		t.Fatal(err)
	}

	analysistest.Run(t, analysistest.TestData(), a, "strict")
}
