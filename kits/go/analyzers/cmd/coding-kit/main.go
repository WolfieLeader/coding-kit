// Command coding-kit runs the Go kit's custom static analyzers and upstream
// x/tools passes that golangci-lint does not yet include.
//
// Usage:
//
//	coding-kit ./...
package main

import (
	"golang.org/x/tools/go/analysis/multichecker"

	"github.com/WolfieLeader/coding-kit/kits/go/analyzers"
)

func main() {
	multichecker.Main(analyzers.All()...)
}
