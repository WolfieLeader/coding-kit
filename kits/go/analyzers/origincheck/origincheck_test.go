package origincheck_test

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/analysistest"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/origincheck"
)

func TestAnalyzer(t *testing.T) {
	t.Parallel()

	analysistest.Run(t, analysistest.TestData(), origincheck.Analyzer, "a", "cases")
}

// TestLongLiteral reads a table and a list of options with thousands of entries. One walk takes a few
// milliseconds, and a walk for each entry took 26 seconds: the limit is far from both.
func TestLongLiteral(t *testing.T) {
	t.Parallel()

	const (
		entries = 20_000
		limit   = 5 * time.Second
	)

	var src strings.Builder
	src.WriteString("package long\n\ntype options struct{ AllowCredentials bool }\n\nfunc tables() (any, any) {\n\ttable := map[string]string{\n")
	for i := range entries {
		fmt.Fprintf(&src, "\t\t\"key%d\": \"value\",\n", i)
	}
	src.WriteString("\t}\n\tlist := []options{\n")
	for range entries {
		src.WriteString("\t\t{AllowCredentials: true},\n")
	}
	src.WriteString("\t}\n\n\treturn table, list\n}\n")

	gopath := t.TempDir()
	dir := filepath.Join(gopath, "src", "long")
	if err := os.MkdirAll(dir, 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "long.go"), []byte(src.String()), 0o600); err != nil {
		t.Fatal(err)
	}

	analysistest.Run(t, gopath, &analysis.Analyzer{
		Name: "timed",
		Doc:  "measure origincheck without the time it takes to load the package",
		Run: func(pass *analysis.Pass) (any, error) {
			start := time.Now()
			result, err := origincheck.Analyzer.Run(pass)
			if took := time.Since(start); took > limit {
				t.Errorf("%d entries took %s", 2*entries, took)
			}

			return result, err
		},
	}, "long")
}
