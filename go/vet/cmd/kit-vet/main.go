// Command kit-vet runs the Go kit's custom static analyzers and upstream
// x/tools passes that golangci-lint does not yet include.
//
// Usage:
//
//	kit-vet ./...
package main

import (
	"golang.org/x/tools/go/analysis/multichecker"

	"github.com/WolfieLeader/coding-kit/go/vet"
)

func main() {
	multichecker.Main(analyzers.All()...)
}
