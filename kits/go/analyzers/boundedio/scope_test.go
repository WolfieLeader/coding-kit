package boundedio_test

import (
	"testing"

	"golang.org/x/tools/go/analysis/analysistest"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/boundedio"
)

// TestScope checks where a limit counts: on every way to the read, and for the handlers that get it.
func TestScope(t *testing.T) {
	t.Parallel()

	analysistest.Run(t, analysistest.TestData(), boundedio.Analyzer, "branches", "wrapped")
}
