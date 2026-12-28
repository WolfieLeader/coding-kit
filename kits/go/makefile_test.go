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

// TestMakefileRunsWhatTheProjectHas holds that make verify runs the migration checks, sqlc vet and zizmor in a project
// with their files, passes in one without them, and fails when one of them does.
func TestMakefileRunsWhatTheProjectHas(t *testing.T) {
	t.Parallel()

	template, err := filepath.Abs("templates/Makefile")
	if err != nil {
		t.Fatal(err)
	}

	// Each tool says how it was called, and fails when FAIL names it.
	const tool = "#!/bin/sh\necho \"${0##*/} $*\"\n[ \"${FAIL:-}\" != \"${0##*/}\" ]\n"

	bin := t.TempDir()
	for _, name := range []string{"sqlc", "zizmor"} {
		if err := os.WriteFile(filepath.Join(bin, name), []byte(tool), 0o700); err != nil {
			t.Fatal(err)
		}
	}

	const (
		script = "scripts/check-migrations.sh"
		audit  = "--persona=auditor --no-ignores --strict-collection .github"
	)

	for _, test := range []struct {
		name  string
		files []string
		args  []string
		fail  string
		want  string
	}{
		{name: "nothing to check"},
		{name: "migrations", files: []string{script}, want: "check-migrations.sh migrations\n"},
		{name: "migrations in other folders", files: []string{script}, args: []string{"MIGRATIONS=db/a db/b"}, want: "check-migrations.sh db/a db/b\n"},
		{name: "a bad migration", files: []string{script}, fail: "check-migrations.sh", want: "check-migrations.sh migrations\n"},
		{name: "queries", files: []string{"sqlc.yaml"}, want: "sqlc vet\n"},
		{name: "a bad query", files: []string{"sqlc.yaml"}, fail: "sqlc", want: "sqlc vet\n"},
		{name: "workflows", files: []string{".github/dependabot.yml"}, want: "zizmor --offline " + audit + "\n"},
		{name: "workflows and a config", files: []string{".github/dependabot.yml", "zizmor.yml"}, want: "zizmor --offline --config zizmor.yml " + audit + "\n"},
		{name: "a bad workflow", files: []string{".github/dependabot.yml"}, fail: "zizmor", want: "zizmor --offline " + audit + "\n"},
	} {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			dir := t.TempDir()
			for _, name := range test.files {
				file := filepath.Join(dir, name)
				if err := os.MkdirAll(filepath.Dir(file), 0o700); err != nil {
					t.Fatal(err)
				}

				if err := os.WriteFile(file, []byte(tool), 0o600); err != nil {
					t.Fatal(err)
				}
			}

			cmd := exec.CommandContext(t.Context(), "make", append([]string{"-s", "-f", template, "migrations", "sqlc", "zizmor"}, test.args...)...)
			cmd.Dir = dir
			cmd.Env = []string{"PATH=" + bin + ":" + os.Getenv("PATH"), "FAIL=" + test.fail}

			out, err := cmd.Output()
			if string(out) != test.want || (err != nil) != (test.fail != "") {
				t.Errorf("make said %q (%v), want %q", out, err, test.want)
			}
		})
	}

	out, err := exec.CommandContext(t.Context(), "make", "-n", "-f", template, "verify").CombinedOutput()
	if err != nil {
		t.Fatalf("make -n verify: %v\n%s", err, out)
	}

	for _, want := range []string{script, "sqlc vet", "zizmor --offline"} {
		if !strings.Contains(string(out), want) {
			t.Errorf("make verify does not run %s", want)
		}
	}
}
