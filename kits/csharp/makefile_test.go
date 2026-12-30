package csharp

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// TestMakefileGatesCanFail runs templates/Makefile with a dotnet that answers like the real one: the package list
// exits 0 with a finding in its report, and a test run exits 14 below the coverage threshold it was given.
func TestMakefileGatesCanFail(t *testing.T) {
	t.Parallel()

	template, err := filepath.Abs(filepath.Join("templates", "Makefile"))
	if err != nil {
		t.Fatal(err)
	}

	const dotnet = `#!/bin/sh
case "$1 $2" in
"package list") echo "$REPORT"; exit "${LIST_EXIT:-0}" ;;
"test --solution")
	while [ $# -gt 0 ]; do
		if [ "$1" = --coverlet-threshold ] && [ "$2" -gt 90 ]; then exit 14; fi
		shift
	done ;;
esac
`

	bin := t.TempDir()
	if err := os.WriteFile(filepath.Join(bin, "dotnet"), []byte(dotnet), 0o700); err != nil {
		t.Fatal(err)
	}

	const (
		clean      = `REPORT={"projects":[{"path":"Service.csproj"}]}`
		vulnerable = `REPORT={"projects":[{"frameworks":[{"topLevelPackages":[{"id":"A","vulnerabilities":[{"severity":"High"}]}]}]}]}`
	)

	for _, test := range []struct {
		name  string
		args  []string
		env   []string
		files []string
		fails bool
	}{
		{name: "coverage above the floor", args: []string{"coverage"}},
		{name: "coverage below the floor", args: []string{"coverage", "COV_MIN=100"}, fails: true},
		{name: "no vulnerable package", args: []string{"audit"}, env: []string{clean}},
		{name: "a vulnerable package", args: []string{"audit"}, env: []string{vulnerable}, fails: true},
		{name: "a package list that fails", args: []string{"audit"}, env: []string{clean, "LIST_EXIT=1"}, fails: true},
		{name: "nothing for Docker", args: []string{"docker"}, env: []string{"CI=true"}},
		{name: "a Compose file without the Docker kit's script", args: []string{"docker"}, files: []string{"compose.yaml"}},
		{name: "the same in CI", args: []string{"docker"}, env: []string{"CI=true"}, files: []string{"compose.yaml"}, fails: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			dir := t.TempDir()
			for _, name := range test.files {
				if err := os.WriteFile(filepath.Join(dir, name), nil, 0o600); err != nil {
					t.Fatal(err)
				}
			}

			cmd := exec.CommandContext(t.Context(), "make", append([]string{"-f", template}, test.args...)...)
			cmd.Dir = dir
			cmd.Env = append([]string{"PATH=" + bin + ":" + os.Getenv("PATH")}, test.env...)

			out, err := cmd.CombinedOutput()
			if (err != nil) != test.fails {
				t.Errorf("make %s: %v, want failure %t\n%s", strings.Join(test.args, " "), err, test.fails, out)
			}
		})
	}
}
