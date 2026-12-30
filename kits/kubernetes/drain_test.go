package kubernetes

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// TestDrainTemplate copies templates/helm_drain_test.go.tmpl beside a chart's values, as a project does, and
// runs it there. The first case is a chart that drains, and each other one breaks one thing.
func TestDrainTemplate(t *testing.T) {
	t.Parallel()

	const good = "terminationGracePeriodSeconds: 45\nlifecycle:\n  preStopSleepSeconds: 5\nshutdown:\n  drainTimeoutSeconds: 30\nimage:\n  tag: 1.4.0\n"

	template, err := os.ReadFile(filepath.Join("templates", "helm_drain_test.go.tmpl"))
	if err != nil {
		t.Fatal(err)
	}

	for name, tc := range map[string]struct{ values, overlay, want string }{
		"drains":                    {values: good},
		"drains in production too":  {values: good, overlay: "terminationGracePeriodSeconds: 60\nshutdown:\n  drainTimeoutSeconds: 45\n"},
		"killed before it drained":  {values: strings.Replace(good, "45", "20", 1), want: "values.yaml: terminationGracePeriodSeconds (20) < preStopSleepSeconds (5) + drainTimeoutSeconds (30)"},
		"killed only in production": {values: good, overlay: "shutdown:\n  drainTimeoutSeconds: 60\n", want: "values-prod.yaml: terminationGracePeriodSeconds (45) < preStopSleepSeconds (5) + drainTimeoutSeconds (60)"},
		"no grace period":           {values: strings.Replace(good, "terminationGracePeriodSeconds: 45\n", "", 1), want: "terminationGracePeriodSeconds must be set to a positive integer"},
		"no sleep before the stop":  {values: strings.Replace(good, "preStopSleepSeconds: 5", "preStopSleepSeconds: 0", 1), want: "lifecycle.preStopSleepSeconds must be > 0"},
		"root in an overlay":        {values: good, overlay: "securityContext:\n  runAsUser: 0\n", want: "unsafe setting securityContext.runAsUser=0"},
		"a tag that moves":          {values: strings.Replace(good, "1.4.0", "latest", 1), want: `image.tag must not be "latest"`},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()

			dir := t.TempDir()
			module(t, dir)

			files := map[string]string{"helm_drain_test.go": string(template), "values.yaml": tc.values}
			if tc.overlay != "" {
				files["values-prod.yaml"] = tc.overlay
			}

			for file, content := range files {
				if err := os.WriteFile(filepath.Join(dir, file), []byte(content), 0o600); err != nil {
					t.Fatal(err)
				}
			}

			cmd := exec.CommandContext(t.Context(), "go", "test", "-count=1", ".")
			cmd.Dir = dir

			out, err := cmd.CombinedOutput()
			if tc.want == "" && err != nil {
				t.Errorf("go test: %v\n%s", err, out)
			}

			if tc.want != "" && (err == nil || !strings.Contains(string(out), tc.want)) {
				t.Errorf("go test doesn't report %q (%v)\n%s", tc.want, err, out)
			}
		})
	}
}
