package swift

import (
	"bytes"
	"encoding/json/v2"
	"errors"
	"os/exec"
	"path/filepath"
	"slices"
	"testing"

	"github.com/WolfieLeader/coding-kit/internal/ruledocs"
)

// TestDocs runs Opengrep 2.2.0 over every bad and good example in RULES.md and
// fails unless each bad example triggers its own check alone and each good
// example stays silent.
func TestDocs(t *testing.T) {
	t.Parallel()

	k := load(t)
	checks := NamedChecks(k.Own, stateOn)
	config, err := filepath.Abs(filepath.Join("opengrep", "request-input.yaml"))
	if err != nil {
		t.Fatal(err)
	}

	for _, e := range ruledocs.Read(t, checks, map[string]string{"swift": "example.swift"}) {
		t.Run(e.Name, func(t *testing.T) {
			t.Parallel()

			dir := t.TempDir()
			e.Write(t, dir)

			got := runOpengrep(t, dir, config)
			if !slices.Equal(got, e.Want) {
				t.Errorf("opengrep reported %v, want %v", got, e.Want)
			}
		})
	}
}

// TestOpengrepFixtures executes Opengrep's own ruleid/ok fixture suite under opengrep/.
func TestOpengrepFixtures(t *testing.T) {
	t.Parallel()

	cmd := exec.CommandContext(t.Context(), "opengrep", "test", "--timeout=30", "opengrep")
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("opengrep test failed: %v\n%s", err, string(out))
	}
}

func runOpengrep(t *testing.T, dir, config string) []string {
	t.Helper()

	var stdout, stderr bytes.Buffer

	cmd := exec.CommandContext(
		t.Context(),
		"opengrep",
		"scan",
		"--config", config,
		"--no-rewrite-rule-ids",
		"--no-git-ignore",
		"--quiet",
		"--json",
		".",
	)
	cmd.Dir = dir
	cmd.Stdout, cmd.Stderr = &stdout, &stderr

	err := cmd.Run()

	var exit *exec.ExitError
	if err != nil && (!errors.As(err, &exit) || exit.ExitCode() != 1) {
		t.Fatalf("opengrep failed: %v\n%s%s", err, stdout.String(), stderr.String())
	}

	var parsed struct {
		Results []struct {
			CheckID string `json:"check_id"`
		} `json:"results"`
	}
	if err := json.Unmarshal(stdout.Bytes(), &parsed); err != nil {
		t.Fatalf("parse opengrep JSON: %v\n%s", err, stdout.String())
	}

	var rules []string
	for _, r := range parsed.Results {
		rules = append(rules, r.CheckID)
	}

	slices.Sort(rules)

	return slices.Compact(rules)
}
