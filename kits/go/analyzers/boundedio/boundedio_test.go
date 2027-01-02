package boundedio_test

import (
	"testing"

	"golang.org/x/tools/go/analysis/analysistest"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/boundedio"
)

func TestAnalyzer(t *testing.T) {
	t.Parallel()

	// All in one run, because each run loads net/http and what it needs from source.
	analysistest.Run(t, analysistest.TestData(), boundedio.Analyzer, "a", "branches", "echobody", "elsewhere", "registered", "routers", "upload")
}
