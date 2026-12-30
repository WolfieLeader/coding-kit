// Command render regenerates kits/kotlin/profiles/{service,mobile,native-module,library,cli}/,
// kits/kotlin/LINTERS.md, and kits/kotlin/STACK.md from the kit's YAML decision files.
// Run it from the repository root or kits/kotlin.
package main

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"

	kotlin "github.com/WolfieLeader/coding-kit/kits/kotlin"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintf(os.Stderr, "render: %v\n", err)
		os.Exit(1)
	}
}

func run() error {
	base, err := findKitDir()
	if err != nil {
		return err
	}

	k, err := kotlin.Load()
	if err != nil {
		return fmt.Errorf("load kit: %w", err)
	}

	rendered, err := k.Render()
	if err != nil {
		return fmt.Errorf("render kit: %w", err)
	}

	keys := make([]string, 0, len(rendered))
	for path := range rendered {
		keys = append(keys, path)
	}

	slices.Sort(keys)

	for _, rel := range keys {
		full := filepath.Join(base, rel)
		if err := os.MkdirAll(filepath.Dir(full), 0o750); err != nil {
			return fmt.Errorf("mkdir %s: %w", filepath.Dir(full), err)
		}

		if err := os.WriteFile(full, rendered[rel], 0o600); err != nil {
			return fmt.Errorf("write %s: %w", full, err)
		}
	}

	return nil
}

func findKitDir() (string, error) {
	for _, candidate := range []string{".", filepath.Join("kits", "kotlin")} {
		if _, err := os.Stat(filepath.Join(candidate, "decisions.yaml")); err == nil {
			return candidate, nil
		}
	}

	return "", os.ErrNotExist
}
