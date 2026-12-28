// Command render writes the kit's generated files: one pyproject.toml profile
// per role.
//
// Run it from kits/python after changing decisions.yaml, ruff.yaml, ty.yaml or
// picks.yaml:
//
//	go run ./cmd/render
package main

import (
	"fmt"
	"os"

	python "github.com/WolfieLeader/coding-kit/kits/python"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "render:", err)
		os.Exit(1)
	}
}

func run() error {
	k, err := python.Load()
	if err != nil {
		return fmt.Errorf("load the kit: %w", err)
	}

	files, err := k.Files()
	if err != nil {
		return fmt.Errorf("render: %w", err)
	}

	for name, data := range files {
		if err := os.WriteFile(name, data, 0o644); err != nil {
			return fmt.Errorf("write %s: %w", name, err)
		}
	}

	return nil
}
