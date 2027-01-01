// Command coding-kit runs the Go kit's custom static analyzers and upstream
// x/tools passes that golangci-lint does not yet include.
//
// Usage:
//
//	coding-kit ./...
//
// Each report ends with the name of its analyzer, which is also the name of
// its page in docs and of the flag that turns it off.
package main

import (
	"os"
	"strings"

	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/multichecker"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers"
)

func main() {
	all := analyzers.All()
	for i, a := range all {
		all[i] = named(a)
	}

	if code, ok := runUnits(os.Args[1:], all); ok {
		os.Exit(code)
	}

	multichecker.Main(all...)
}

// named returns a copy of a whose reports end with its name, as in "... (sqltext)".
func named(a *analysis.Analyzer) *analysis.Analyzer {
	suffix := " (" + a.Name + ")"

	withName := *a
	withName.Run = func(pass *analysis.Pass) (any, error) {
		renamed := *pass
		renamed.Report = func(d analysis.Diagnostic) {
			d.Message = strings.TrimSuffix(d.Message, suffix) + suffix
			pass.Report(d)
		}

		return a.Run(&renamed)
	}

	return &withName
}
