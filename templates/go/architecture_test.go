// Copy-and-adapt Go repository architecture boundary test.
//
// Enforces two structural invariants with zero external dependencies:
//  1. Every non-hidden top-level package directory under `internal/` is explicitly declared
//     in `allowedPackages` (prevents sprawl and junk-drawer packages like `internal/utils`).
//  2. Every declared Go package contains a `doc.go` file explaining the package's ownership
//     and dependency boundary for humans and coding agents.
package architecture_test

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// Update this list deliberately when adding a new bounded context under internal/.
var allowedInternalPackages = map[string]bool{
	"config":  true,
	"domain":  true,
	"httpapi": true,
	"store":   true,
}

var bannedPackageNames = []string{"util", "utils", "helper", "helpers", "common", "misc", "shared"}

func TestInternalPackageBoundaries(t *testing.T) {
	t.Parallel()

	root := filepath.Join("..", "internal")
	entries, err := os.ReadDir(root)
	if os.IsNotExist(err) {
		t.Skip("no internal/ directory yet; adapt root path to your module layout")
	}
	if err != nil {
		t.Fatalf("read internal/: %v", err)
	}

	for _, entry := range entries {
		if !entry.IsDir() || strings.HasPrefix(entry.Name(), ".") {
			continue
		}
		name := entry.Name()
		if slices.Contains(bannedPackageNames, strings.ToLower(name)) {
			t.Errorf("internal/%s is a junk-drawer package name; group code by domain ownership instead", name)
			continue
		}
		if !allowedInternalPackages[name] {
			t.Errorf("undeclared package internal/%s: document its boundary and add it to allowedInternalPackages", name)
			continue
		}

		docPath := filepath.Join(root, name, "doc.go")
		data, readErr := os.ReadFile(docPath)
		if readErr != nil {
			t.Errorf("internal/%s is missing doc.go (%v); add a short package comment explaining ownership", name, readErr)
			continue
		}
		if !strings.Contains(string(data), "package "+name) {
			t.Errorf("internal/%s/doc.go does not declare `package %s`", name, name)
		}
	}
}
