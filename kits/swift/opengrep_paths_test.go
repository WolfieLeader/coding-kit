package swift

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

const hostFromOutside = `import Foundation

func check(host: String) {
  let url = "https://\(host)/status"
  _ = HTTPClientRequest(url: url)
}
`

const rawAfterImport = `import Foundation
%s

func find(name: String) {
  let text = "\(name)"
  _ = runner.raw(text)
  let kept: Line = .raw(text)
}
`

// TestOpengrepPaths checks what the fixture suite can't: a rule that skips a folder.
func TestOpengrepPaths(t *testing.T) {
	t.Parallel()

	config, err := filepath.Abs(filepath.Join("opengrep", "request-input.yaml"))
	if err != nil {
		t.Fatal(err)
	}

	for _, c := range []struct {
		path string
		head string
		want []string
	}{
		{"Sources/App/Probe.swift", "", []string{"outbound-url"}},
		{"Sources/App/LoadTests.swift", "", []string{"outbound-url"}},
		// A name that ends in `Tests` makes no test: these folders ship.
		{"Sources/ABTests/Redirect.swift", "", []string{"outbound-url"}},
		{"Sources/App/LoadTests/H.swift", "", []string{"outbound-url"}},
		{"Sources/App/SpeedTests/H.swift", "", []string{"outbound-url"}},
		{"ABTests/Redirect.swift", "", []string{"outbound-url"}},
		{"Tests/AppTests/Foo.swift", "", nil},
		{"Packages/C/Tests/CTests/Foo.swift", "", nil},
		// Xcode puts tests in a folder of any name, so the import tells.
		{"AppTests/Foo.swift", "import XCTest\n", nil},
		{"AppTests/Bar.swift", "@testable import App\nimport Testing\n", nil},
	} {
		t.Run(c.path, func(t *testing.T) {
			t.Parallel()

			dir := t.TempDir()
			writeSwift(t, filepath.Join(dir, c.path), c.head+hostFromOutside)

			if got := runOpengrep(t, dir, config); !slices.Equal(got, c.want) {
				t.Errorf("opengrep reported %v, want %v", got, c.want)
			}
		})
	}
}

// TestOpengrepRawImports checks that an SQL module makes `.raw` of any receiver a query.
func TestOpengrepRawImports(t *testing.T) {
	t.Parallel()

	config, err := filepath.Abs(filepath.Join("opengrep", "request-input.yaml"))
	if err != nil {
		t.Fatal(err)
	}

	for _, c := range []struct {
		line string
		want []string
	}{
		{"import SQLKit", []string{"sql-text"}},
		{"@preconcurrency import SQLKit", []string{"sql-text"}},
		{"public import SQLKit", []string{"sql-text"}},
		{"import struct SQLKit.SQLQueryString", []string{"sql-text"}},
		{"import FluentPostgresDriver", []string{"sql-text"}},
		{"import SwiftUI", nil},
	} {
		t.Run(c.line, func(t *testing.T) {
			t.Parallel()

			dir := t.TempDir()
			writeSwift(t, filepath.Join(dir, "App.swift"), fmt.Sprintf(rawAfterImport, c.line))

			if got := runOpengrep(t, dir, config); !slices.Equal(got, c.want) {
				t.Errorf("opengrep reported %v, want %v", got, c.want)
			}
		})
	}
}

func writeSwift(t *testing.T, path, text string) {
	t.Helper()

	if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
		t.Fatal(err)
	}

	if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
}
