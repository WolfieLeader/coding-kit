package boundedio_test

import (
	"testing"

	"golang.org/x/tools/go/analysis/analysistest"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/boundedio"
)

func TestAnalyzer(t *testing.T) {
	t.Parallel()

	analysistest.Run(t, analysistest.TestData(), boundedio.Analyzer, "a", "dispatch", "keeper", "limited", "limiter", "middleware", "ownlimit",
		"ownlimitgin", "ownlimithelper", "perhandler", "server", "table")
}
