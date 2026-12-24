package sharedcache_test

import (
	"testing"

	"golang.org/x/tools/go/analysis/analysistest"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/sharedcache"
)

func TestAnalyzer(t *testing.T) {
	t.Parallel()

	analysistest.Run(t, analysistest.TestData(), sharedcache.Analyzer, "a", "cases")
}
