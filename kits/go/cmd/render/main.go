// Command render writes the kit's generated files: one golangci-lint
// configuration per role, the pages that explain every linter decision and
// every pick, and the generated part of the fixtures.
//
// Run it from go after changing decisions.yaml, checks.yaml, picks.yaml
// or settings.yaml:
//
//	go run ./cmd/render
package main

import (
	"errors"
	"fmt"
	"os"
	"path"

	kit "github.com/WolfieLeader/coding-kit/kits/go"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "render:", err)
		os.Exit(1)
	}
}

func run() error {
	const repo = "../.."

	k, err := kit.Load(os.DirFS(repo))
	if err != nil {
		return fmt.Errorf("load the kit: %w", err)
	}

	files, err := k.Files(os.DirFS(repo))
	if err != nil {
		return fmt.Errorf("render: %w", err)
	}

	out, err := os.OpenRoot(".")
	if err != nil {
		return fmt.Errorf("open the kit folder: %w", err)
	}

	for name, data := range files {
		if err := write(out, name, data); err != nil {
			return fmt.Errorf("write %s: %w", name, errors.Join(err, out.Close()))
		}
	}

	if err := out.Close(); err != nil {
		return fmt.Errorf("close the kit folder: %w", err)
	}

	return nil
}

func write(out *os.Root, name string, data []byte) error {
	if err := out.MkdirAll(path.Dir(name), 0o755); err != nil {
		return fmt.Errorf("create the folder: %w", err)
	}

	if err := out.WriteFile(name, data, 0o644); err != nil {
		return fmt.Errorf("write the file: %w", err)
	}

	return nil
}
