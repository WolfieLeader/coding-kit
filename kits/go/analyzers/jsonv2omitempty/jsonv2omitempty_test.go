package jsonv2omitempty_test

import (
	"testing"

	"golang.org/x/tools/go/analysis/analysistest"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/jsonv2omitempty"
)

func TestAnalyzer(t *testing.T) {
	t.Parallel()

	analysistest.Run(t, analysistest.TestData(), jsonv2omitempty.Analyzer, "a", "example/internal/wire", "intest", "program")
}
