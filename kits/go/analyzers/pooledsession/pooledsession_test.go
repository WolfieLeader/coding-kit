package pooledsession

import (
	"testing"

	"golang.org/x/tools/go/analysis/analysistest"
)

func TestAnalyzer(t *testing.T) {
	t.Parallel()

	analysistest.Run(t, analysistest.TestData(), Analyzer, "a", "duck", "lite", "litepg", "litepgx", "litetest")
}

// TestStrict also reads what runs on one connection that the code holds.
func TestStrict(t *testing.T) {
	t.Parallel()

	strict := newAnalyzer()
	if err := strict.Flags.Set("strict", "true"); err != nil {
		t.Fatal(err)
	}

	analysistest.Run(t, analysistest.TestData(), strict, "strict")
}
