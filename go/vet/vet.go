// Package vet exports the Go static analyzers bundled into the coding-kit command.
package vet

import (
	"golang.org/x/tools/go/analysis"
	"golang.org/x/tools/go/analysis/passes/scannererr"
	"golang.org/x/tools/go/analysis/passes/sqlrowserr"

	"github.com/WolfieLeader/coding-kit/go/vet/boundedio"
	"github.com/WolfieLeader/coding-kit/go/vet/connectvalidate"
	"github.com/WolfieLeader/coding-kit/go/vet/connstream"
	"github.com/WolfieLeader/coding-kit/go/vet/franzgo"
	"github.com/WolfieLeader/coding-kit/go/vet/gooselock"
	"github.com/WolfieLeader/coding-kit/go/vet/httpclienttimeout"
	"github.com/WolfieLeader/coding-kit/go/vet/httperrortext"
	"github.com/WolfieLeader/coding-kit/go/vet/internal/typeutil"
	"github.com/WolfieLeader/coding-kit/go/vet/invisiblechar"
	"github.com/WolfieLeader/coding-kit/go/vet/jsonduration"
	"github.com/WolfieLeader/coding-kit/go/vet/jsonv2omitempty"
	"github.com/WolfieLeader/coding-kit/go/vet/mainrootctx"
	"github.com/WolfieLeader/coding-kit/go/vet/pgxrowsaffected"
	"github.com/WolfieLeader/coding-kit/go/vet/protojson"
	"github.com/WolfieLeader/coding-kit/go/vet/secretequal"
	"github.com/WolfieLeader/coding-kit/go/vet/shutdown"
	"github.com/WolfieLeader/coding-kit/go/vet/slogsafe"
	"github.com/WolfieLeader/coding-kit/go/vet/telemetrykeys"
	"github.com/WolfieLeader/coding-kit/go/vet/testclock"
	"github.com/WolfieLeader/coding-kit/go/vet/timeequal"
	"github.com/WolfieLeader/coding-kit/go/vet/txscope"
	"github.com/WolfieLeader/coding-kit/go/vet/unfailabletest"
	"github.com/WolfieLeader/coding-kit/go/vet/validatetag"
	"github.com/WolfieLeader/coding-kit/go/vet/websocketorigin"
	"github.com/WolfieLeader/coding-kit/go/vet/wirealloc"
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
		telemetrykeys.Analyzer,
		testclock.Analyzer,
		timeequal.Analyzer,
		txscope.Analyzer,
		validatetag.Analyzer,
		websocketorigin.Analyzer,
	}
}
