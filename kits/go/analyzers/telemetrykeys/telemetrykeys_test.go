package telemetrykeys_test

import (
	"testing"

	"golang.org/x/tools/go/analysis/analysistest"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/telemetrykeys"
)

func TestAnalyzer(t *testing.T) {
	t.Parallel()

	analysistest.Run(t, analysistest.TestData(), telemetrykeys.Analyzer, "a")
}
