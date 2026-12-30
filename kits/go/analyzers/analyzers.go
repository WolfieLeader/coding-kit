// Package analyzers exports the Go static analyzers bundled into the coding-kit command.
package analyzers

import (
	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/scannererr"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/boundedio"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/connectvalidate"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/connstream"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/droppedcheck"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/failopen"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/franzgo"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/ginabort"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/gooselock"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/hostlink"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/httpclienttimeout"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/httperrortext"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/internal/typeutil"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/invisiblechar"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/jsonduration"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/jsonv2omitempty"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/mainrootctx"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/massassign"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/origincheck"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/osroot"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/passwordhash"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/pgxrowsaffected"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/plainhttp"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/pooledsession"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/protojson"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/queryloop"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/regexloop"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/requestcode"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/secretanswer"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/secretequal"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/sharedcache"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/shutdown"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/slogsafe"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/sqltext"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/stalewrite"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/telemetrykeys"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/testclock"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/timeequal"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/tokencheck"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/txscope"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/unfailabletest"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/unreadcase"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/validatetag"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/websocketorigin"
	"github.com/WolfieLeader/coding-kit/kits/go/analyzers/wirealloc"
)

// RoleEnv names the environment variable that tells the analyzers the
// project's role (service, library, or cli).
const RoleEnv = typeutil.RoleEnv

// All returns every analyzer the coding-kit command runs: scannererr of x/tools, which
// golangci-lint doesn't have yet, plus the kit's custom analyzers. sqlrowserr of x/tools
// is left out, because rowserrcheck finds the same and reads pgx too.
func All() []*analysis.Analyzer {
	all := make([]*analysis.Analyzer, 0, 1+len(Custom()))
	all = append(all, outsideTests(scannererr.Analyzer))

	return append(all, Custom()...)
}

// outsideTests returns a without its reports in test files. A test whose scan
// was cut short misses a line that it asks for, and fails for that.
func outsideTests(a *analysis.Analyzer) *analysis.Analyzer {
	outside := *a
	outside.Run = func(pass *analysis.Pass) (any, error) {
		filtered := *pass
		filtered.Report = func(d analysis.Diagnostic) {
			if !typeutil.IsTestPos(pass, d.Pos) {
				pass.Report(d)
			}
		}

		return a.Run(&filtered)
	}

	return &outside
}

// Custom returns the custom go/analysis passes authored in this module.
func Custom() []*analysis.Analyzer {
	return []*analysis.Analyzer{
		boundedio.Analyzer,
		connectvalidate.Analyzer,
		connstream.Analyzer,
		droppedcheck.Analyzer,
		failopen.Analyzer,
		franzgo.Analyzer,
		ginabort.Analyzer,
		gooselock.Analyzer,
		hostlink.Analyzer,
		httpclienttimeout.Analyzer,
		httperrortext.Analyzer,
		invisiblechar.Analyzer,
		jsonduration.Analyzer,
		jsonv2omitempty.Analyzer,
		mainrootctx.Analyzer,
		massassign.Analyzer,
		origincheck.Analyzer,
		osroot.Analyzer,
		passwordhash.Analyzer,
		pgxrowsaffected.Analyzer,
		plainhttp.Analyzer,
		pooledsession.Analyzer,
		protojson.Analyzer,
		queryloop.Analyzer,
		regexloop.Analyzer,
		requestcode.Analyzer,
		secretanswer.Analyzer,
		secretequal.Analyzer,
		sharedcache.Analyzer,
		shutdown.Analyzer,
		slogsafe.Analyzer,
		sqltext.Analyzer,
		stalewrite.Analyzer,
		telemetrykeys.Analyzer,
		testclock.Analyzer,
		timeequal.Analyzer,
		tokencheck.Analyzer,
		txscope.Analyzer,
		unfailabletest.Analyzer,
		unreadcase.Analyzer,
		validatetag.Analyzer,
		websocketorigin.Analyzer,
		wirealloc.Analyzer,
	}
}
