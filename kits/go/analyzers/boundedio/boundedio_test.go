package boundedio_test

import (
	"testing"

	"golang.org/x/tools/go/analysis/analysistest"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/boundedio"
)

func TestAnalyzer(t *testing.T) {
	t.Parallel()

	for _, pkg := range []string{
		"a", "dispatch", "keeper", "limited", "limiter", "middleware", "ownlimit", "ownlimitboth", "ownlimitcallback", "ownlimitcalls", "ownlimitclone",
		"ownlimitcontext", "ownlimitcopy", "ownlimitexported", "ownlimitfunc", "ownlimitfuncs", "ownlimitgin", "ownlimitgincopy", "ownlimithelper", "ownlimitiface", "ownlimitmain", "ownlimitshared", "perhandler", "server", "table", "upload", "uploadlimit",
	} {
		t.Run(pkg, func(t *testing.T) {
			t.Parallel()
			analysistest.Run(t, analysistest.TestData(), boundedio.Analyzer, pkg)
		})
	}
}
