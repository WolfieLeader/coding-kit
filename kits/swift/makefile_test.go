package swift

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// TestMakefileGatesFail runs the template with stand-ins for the tools: a gate that can't check must fail.
func TestMakefileGatesFail(t *testing.T) {
	t.Parallel()

	tests := map[string]struct {
		args       []string
		report     string // what llvm-cov prints; empty means that it fails
		dockerfile bool
		passes     bool
	}{
		"coverage above the floor":        {args: []string{"coverage"}, report: coverageReport("95.00%"), passes: true},
		"coverage below the floor":        {args: []string{"coverage"}, report: coverageReport("80.00%")},
		"coverage without a total":        {args: []string{"coverage"}, report: "Filename Regions\n"},
		"coverage when llvm-cov fails":    {args: []string{"coverage"}},
		"codegen that fails":              {args: []string{"codegen-check", "PROFILE=native-module", "CODEGEN_CMD=false"}},
		"codegen that works":              {args: []string{"codegen-check", "PROFILE=native-module", "CODEGEN_CMD=echo 'a b'"}, passes: true},
		"codegen without a command":       {args: []string{"codegen-check", "PROFILE=native-module"}, passes: true},
		"codegen of a service":            {args: []string{"codegen-check", "CODEGEN_CMD=false"}, passes: true},
		"apple checks without the script": {args: []string{"apple-config", "PROFILE=mobile"}},
		"apple checks of a service":       {args: []string{"apple-config"}, passes: true},
		"a profile with a capital letter": {args: []string{"apple-config", "PROFILE=Mobile"}},
		"a profile that isn't one":        {args: []string{"apple-config", "PROFILE=mobil"}},
		"two profiles":                    {args: []string{"apple-config", "PROFILE=mobile service"}},
		"docker when hadolint fails":      {args: []string{"docker"}, dockerfile: true},
		"docker without a Dockerfile":     {args: []string{"docker"}, passes: true},
	}

	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			t.Parallel()

			dir := t.TempDir()
			bin := filepath.Join(dir, "bin")
			writeTool(t, bin, "swift", `case "$*" in *--show-bin-path*) echo "$PWD/out" ;; esac`)
			writeTool(t, bin, "git", "exit 0")

			llvm := "exit 1"
			if test.report != "" {
				llvm = "printf '%s' '" + test.report + "'"
			}

			writeTool(t, bin, "xcrun", llvm)
			writeTool(t, filepath.Join(dir, "out"), "AppPackageTests.xctest", "exit 0")

			writeTool(t, bin, "hadolint", "exit 1")
			writeTool(t, bin, "node", "exit 0")

			if test.dockerfile {
				writeTool(t, dir, "Dockerfile", "")
				writeTool(t, filepath.Join(dir, "scripts"), "check-docker.ts", "")
			}

			makefile, err := filepath.Abs("templates/Makefile")
			if err != nil {
				t.Fatal(err)
			}

			cmd := exec.CommandContext(t.Context(), "make", append([]string{"-f", makefile}, test.args...)...)
			cmd.Dir = dir
			cmd.Env = append(os.Environ(), "PATH="+bin+string(os.PathListSeparator)+os.Getenv("PATH"))

			out, err := cmd.CombinedOutput()
			if (err == nil) != test.passes {
				t.Errorf("make %s: passes = %t, want %t\n%s", strings.Join(test.args, " "), err == nil, test.passes, out)
			}
		})
	}
}

func coverageReport(lines string) string {
	return "TOTAL 10 1 90.00% 5 0 100.00% 100 5 " + lines + " 0 0 -\n"
}

func writeTool(t *testing.T, dir, name, body string) {
	t.Helper()

	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}

	if err := os.WriteFile(filepath.Join(dir, name), []byte("#!/bin/sh\n"+body+"\n"), 0o755); err != nil {
		t.Fatal(err)
	}
}
