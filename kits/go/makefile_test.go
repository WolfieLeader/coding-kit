package kit

import (
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

// TestMakefileLeavesRoomForOtherWork runs templates/Makefile and reads how many targets run at once and how many cores
// each Go command gets. Ten Go targets that each take every core stop a computer that other agents work on too.
func TestMakefileLeavesRoomForOtherWork(t *testing.T) {
	t.Parallel()

	template, err := filepath.Abs("templates/Makefile")
	if err != nil {
		t.Fatal(err)
	}

	// Each target waits for the next one's file, so all three pass only when three run at once.
	probe := "include " + template + `
print:
	@echo "cpus=$(CPUS) jobs=$(JOBS) procs=$${GOMAXPROCS-unset}"
meet: meet-1 meet-2 meet-3
meet-1 meet-2 meet-3:
	@: >$@.here; for i in 1 2 3 4 5 6 7 8 9 10; do \
		[ -e meet-1.here ] && [ -e meet-2.here ] && [ -e meet-3.here ] && exit 0; sleep 0.1; done; exit 1
`
	run := func(t *testing.T, target string, env ...string) (string, error) {
		t.Helper()

		dir := t.TempDir()
		if err := os.WriteFile(filepath.Join(dir, "Makefile"), []byte(probe), 0o600); err != nil {
			t.Fatal(err)
		}

		cmd := exec.CommandContext(t.Context(), "make", target)
		cmd.Dir = dir
		cmd.Env = append([]string{"PATH=" + os.Getenv("PATH")}, env...)
		out, err := cmd.Output()

		return string(out), err
	}

	said, err := run(t, "print")
	if err != nil {
		t.Fatalf("make print: %v", err)
	}

	found := regexp.MustCompile(`^cpus=(\d+) `).FindStringSubmatch(said)
	if found == nil {
		t.Fatalf("make print said %q", said)
	}

	cpus, err := strconv.Atoi(found[1])
	if err != nil {
		t.Fatal(err)
	}

	all, half := strconv.Itoa(cpus), strconv.Itoa(max(2, cpus/2))

	for _, test := range []struct {
		name string
		env  []string
		want string
	}{
		{"your computer", nil, "jobs=2 procs=" + half},
		{"CI", []string{"CI=true"}, "jobs=" + all + " procs=unset"},
		{"your own numbers", []string{"JOBS=5", "GOMAXPROCS=1"}, "jobs=5 procs=1"},
		{"your own cores in CI", []string{"CI=true", "GOMAXPROCS=3"}, "jobs=" + all + " procs=3"},
	} {
		if got, err := run(t, "print", test.env...); err != nil || got != "cpus="+all+" "+test.want+"\n" {
			t.Errorf("%s: make said %q (%v), want %q", test.name, got, err, test.want)
		}
	}

	if _, err := run(t, "meet"); err == nil {
		t.Error("three targets ran at once on your computer, want two")
	}

	if _, err := run(t, "meet", "JOBS=3"); err != nil {
		t.Errorf("JOBS=3 did not run three targets at once: %v", err)
	}
}

func TestVulnerabilityTool(t *testing.T) {
	t.Parallel()
	cmd := exec.CommandContext(t.Context(), "make", "-n", "-f", "templates/Makefile", "govulncheck")
	out, err := cmd.CombinedOutput()
	if err != nil || !strings.Contains(string(out), "go tool govulncheck ./...") {
		t.Errorf("want the module's tool, got %s (%v)", out, err)
	}
}
