package shutdown_test

import (
	"fmt"
	"strings"
	"testing"

	"golang.org/x/tools/go/analysis/analysistest"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/shutdown"
)

func TestAnalyzer(t *testing.T) {
	t.Parallel()

	analysistest.Run(t, analysistest.TestData(), shutdown.Analyzer, "a", "sigint", "sigsplit", "sigall", "siglist", "siglistint", "sigother", "sigsent", "siggiven", "sigadded")
}

// TestCLI checks that a cli's SIGINT-only handler passes, and that the same
// package is flagged in a service.
func TestCLI(t *testing.T) {
	t.Setenv(analyzers.RoleEnv, "cli")
	analysistest.Run(t, analysistest.TestData(), shutdown.Analyzer, "sigcli")

	t.Setenv(analyzers.RoleEnv, "service")

	var service errors
	analysistest.Run(&service, analysistest.TestData(), shutdown.Analyzer, "sigcli")

	if len(service) != 1 || !strings.Contains(service[0], "no call in this package catches syscall.SIGTERM") {
		t.Errorf("sigcli in a service: %q, want one SIGTERM finding", service)
	}
}

// errors collects what analysistest reports, for a run that must fail.
type errors []string

func (e *errors) Errorf(format string, args ...any) { *e = append(*e, fmt.Sprintf(format, args...)) }
