// Command render regenerates kits/rust/profiles/{service,library,cli,desktop}/ from
// the kit's YAML decision files. Run it from the repository root or kits/rust.
package main

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"

	rust "github.com/WolfieLeader/coding-kit/kits/rust"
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

	k, err := rust.Load()
	if err != nil {
		return fmt.Errorf("load kit: %w", err)
	}

	rendered := k.Render()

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
	for _, candidate := range []string{".", filepath.Join("kits", "rust")} {
		if _, err := os.Stat(filepath.Join(candidate, "decisions.yaml")); err == nil {
			return candidate, nil
		}
	}

	return "", os.ErrNotExist
}
