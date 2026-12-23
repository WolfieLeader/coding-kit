// Package analyzers exports the Go static analyzers bundled into the coding-kit command.
package analyzers

import (
	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/scannererr"
	"golang.org/x/tools/go/analysis/passes/sqlrowserr"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/boundedio"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/connectvalidate"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/connstream"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/franzgo"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/gooselock"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/httpclienttimeout"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/httperrortext"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/invisiblechar"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/jsonduration"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/jsonv2omitempty"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/mainrootctx"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/pgxrowsaffected"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/protojson"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/secretequal"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/shutdown"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/slogsafe"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/sqltext"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/telemetrykeys"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/testclock"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/timeequal"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/txscope"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/unfailabletest"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/validatetag"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/websocketorigin"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/wirealloc"
)

// RoleEnv names the environment variable that tells the analyzers the
// project's role (service, library, or cli).
const RoleEnv = typeutil.RoleEnv

// All returns every analyzer the coding-kit command runs: upstream x/tools passes not yet
// wired into golangci-lint's govet plus the kit's custom analyzers.
func All() []*analysis.Analyzer {
	all := make([]*analysis.Analyzer, 0, 2+len(Custom()))
	all = append(all, scannererr.Analyzer, sqlrowserr.Analyzer)

	return append(all, Custom()...)
}

// Custom returns the custom go/analysis passes authored in this module.
func Custom() []*analysis.Analyzer {
	return []*analysis.Analyzer{
		boundedio.Analyzer,
		connectvalidate.Analyzer,
		connstream.Analyzer,
		franzgo.Analyzer,
		gooselock.Analyzer,
		httpclienttimeout.Analyzer,
		httperrortext.Analyzer,
		invisiblechar.Analyzer,
		jsonduration.Analyzer,
		protojson.Analyzer,
		unfailabletest.Analyzer,
		wirealloc.Analyzer,
		jsonv2omitempty.Analyzer,
		mainrootctx.Analyzer,
		pgxrowsaffected.Analyzer,
		secretequal.Analyzer,
		shutdown.Analyzer,
		slogsafe.Analyzer,
		sqltext.Analyzer,
		telemetrykeys.Analyzer,
		testclock.Analyzer,
		timeequal.Analyzer,
		txscope.Analyzer,
		validatetag.Analyzer,
		websocketorigin.Analyzer,
	}
}
