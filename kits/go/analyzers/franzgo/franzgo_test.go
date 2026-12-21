package franzgo_test

import (
	"testing"

	"golang.org/x/tools/go/analysis/analysistest"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/franzgo"
)

func TestAnalyzer(t *testing.T) {
	t.Parallel()

	analysistest.Run(t, analysistest.TestData(), franzgo.Analyzer, "a")
}
