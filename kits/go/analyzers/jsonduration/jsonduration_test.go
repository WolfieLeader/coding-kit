package jsonduration_test

import (
	"testing"

	"golang.org/x/tools/go/analysis/analysistest"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/jsonduration"
)

func TestAnalyzer(t *testing.T) {
	t.Parallel()

	analysistest.Run(t, analysistest.TestData(), jsonduration.Analyzer, "a", "v1", "dep", "use")
}
