package githubactions

import (
	"encoding/json/v2"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

// TestRenovateTemplate holds templates/renovate.json to its promise: a release
// waits 7 days, one from npm too, and a security fix or a pin doesn't wait.
func TestRenovateTemplate(t *testing.T) {
	t.Parallel()

	data, err := os.ReadFile(filepath.Join("templates", "renovate.json"))
	if err != nil {
		t.Fatal(err)
	}

	type rule struct {
		Datasources []string `json:"matchDatasources"`
		Updates     []string `json:"matchUpdateTypes"`
		Age         *string  `json:"minimumReleaseAge"`
	}

	var config struct {
		Extends []string `json:"extends"`
		Age     string   `json:"minimumReleaseAge"`
		Rules   []rule   `json:"packageRules"`
		Alerts  struct {
			Enabled bool `json:"enabled"`
			Age     any  `json:"minimumReleaseAge"`
		} `json:"vulnerabilityAlerts"`
	}

	if err := json.Unmarshal(data, &config); err != nil {
		t.Fatal(err)
	}

	if config.Age != "7 days" {
		t.Errorf("a release waits %q, want 7 days", config.Age)
	}

	// The preset has a rule of 3 days for npm, and a rule wins over the top level
	// (lib/config/presets/internal/security.preset.ts:65-70 at Renovate 45.57.0).
	if slices.Contains(config.Extends, "config:best-practices") && !slices.ContainsFunc(config.Rules, func(r rule) bool {
		return slices.Equal(r.Datasources, []string{"npm"}) && slices.Equal(r.Updates, []string{"major", "minor", "patch"}) && r.Age != nil && *r.Age == config.Age
	}) {
		t.Error("no rule gives npm 7 days, so the 3 days of config:best-practices win")
	}

	// It says which build an action or an image in use has, and brings no other one.
	if !slices.ContainsFunc(config.Rules, func(r rule) bool { return slices.Contains(r.Updates, "pinDigest") && r.Age == nil }) {
		t.Error("a pin to a digest waits 7 days, and until then the tag can move")
	}

	if !config.Alerts.Enabled || config.Alerts.Age != nil {
		t.Errorf("a security fix waits: %+v", config.Alerts)
	}

	// The update-bot check takes it as the project's one update bot.
	dir := t.TempDir()
	for name, content := range map[string]string{
		"renovate.json":            string(data),
		".github/workflows/ci.yml": "jobs:\n  test:\n    runs-on: ubuntu-24.04\n    timeout-minutes: 5\n    steps:\n      - run: make test\n",
	} {
		file := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(file), 0o750); err != nil {
			t.Fatal(err)
		}

		if err := os.WriteFile(file, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	if found := checkWorkflows(t, dir); len(found) > 0 {
		t.Errorf("check-workflows.ts reports %v", found)
	}
}
