package sql

import (
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func load(t *testing.T) *Kit {
	t.Helper()

	k, err := Load()
	if err != nil {
		t.Fatalf("load the kit: %v", err)
	}

	return k
}

// TestEveryRuleIsDecided compares the decisions with the rules squawk has at
// the pinned release, which rules.sh writes: a rule an upgrade adds fails
// until it is decided, one it removes fails until its decision goes, and each
// default is squawk's own.
func TestEveryRuleIsDecided(t *testing.T) {
	t.Parallel()

	k := load(t)

	data, err := os.ReadFile(filepath.Join("testdata", "rules", "squawk.txt"))
	if err != nil {
		t.Fatalf("read the rule list: %v", err)
	}

	has := map[string]string{}

	for line := range strings.Lines(string(data)) {
		rule, note, _ := strings.Cut(strings.TrimSpace(line), " ")
		has[rule] = stateOn

		if note == "opt-in" {
			has[rule] = stateOff
		}
	}

	for rule, def := range has {
		i := slices.IndexFunc(k.Rules, func(r Rule) bool { return r.Rule == rule })

		switch {
		case i < 0:
			t.Errorf("%s is not decided", rule)
		case k.Rules[i].Default != def:
			t.Errorf("%s: default %s, and squawk's is %s", rule, k.Rules[i].Default, def)
		}
	}

	for _, r := range k.Rules {
		if _, ok := has[r.Rule]; !ok {
			t.Errorf("%s is decided and squawk %s has no such rule", r.Rule, k.Squawk)
		}
	}
}

// TestEveryOwnCheckIsDeclared holds that check-migrations.sh prints the
// message of each check checks.yaml declares, so a check's reason and message
// live in one place.
func TestEveryOwnCheckIsDeclared(t *testing.T) {
	t.Parallel()

	k := load(t)

	script, err := os.ReadFile(filepath.Join("scripts", "check-migrations.sh"))
	if err != nil {
		t.Fatal(err)
	}

	for _, r := range k.Own {
		if !strings.Contains(string(script), `"`+r.Message+`"`) {
			t.Errorf("checks.yaml declares %s, and check-migrations.sh does not print its message", r.Rule)
		}
	}
}

func TestSquawkArgs(t *testing.T) {
	t.Parallel()

	k := load(t)
	args := strings.Join(k.SquawkArgs(18), " ")

	for _, want := range []string{"--pg-version 18.0", "ban-drop-index", "ban-revoke", "prefer-robust-stmts", "prefer-text-field", "require-enum-value-ordering"} {
		if !strings.Contains(args, want) {
			t.Errorf("the arguments lack %q: %s", want, args)
		}
	}

	include := k.SquawkArgs(19)[1]
	for _, off := range []string{"ban-add-column", "require-table-schema", "ban-create-policy", "ban-alter-generated-expression"} {
		if slices.Contains(strings.Split(include, ","), off) {
			t.Errorf("--include names %s, which is off", off)
		}
	}
}

func TestCheckMigrationsScriptParity(t *testing.T) {
	t.Parallel()

	k := load(t)

	scriptBytes, err := os.ReadFile(filepath.Join("scripts", "check-migrations.sh"))
	if err != nil {
		t.Fatalf("read check-migrations.sh: %v", err)
	}
	script := string(scriptBytes)

	args := k.SquawkArgs(18)
	var wantInc, wantExc string
	for i := 0; i+1 < len(args); i++ {
		switch args[i] {
		case "--include":
			wantInc = args[i+1]
		case "--exclude":
			wantExc = args[i+1]
		}
	}

	incLine := `SQUAWK_INCLUDE="` + wantInc + `"`
	excLine := `SQUAWK_EXCLUDE="` + wantExc + `"`
	if !strings.Contains(script, incLine) {
		t.Errorf("check-migrations.sh SQUAWK_INCLUDE drifted; want %s", incLine)
	}
	if !strings.Contains(script, excLine) {
		t.Errorf("check-migrations.sh SQUAWK_EXCLUDE drifted; want %s", excLine)
	}

	if _, err := exec.LookPath("squawk"); err != nil {
		t.Fatalf("squawk is not installed (tools/tools.tsv pins it): %v", err)
	}

	// Prove deleting the last merged SQL migration fails check-migrations.sh.
	repo := t.TempDir()
	runGit := func(args ...string) {
		t.Helper()
		cmd := exec.Command("git", append([]string{"-c", "commit.gpgsign=false"}, args...)...)
		cmd.Dir = repo
		cmd.Env = append(os.Environ(), "GIT_CONFIG_GLOBAL=/dev/null")
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v: %v\n%s", args, err, out)
		}
	}
	runGit("init", "-b", "main")
	runGit("config", "user.name", "Test")
	runGit("config", "user.email", "test@example.com")

	migDir := filepath.Join(repo, "migrations")
	if err := os.MkdirAll(migDir, 0o755); err != nil {
		t.Fatal(err)
	}
	migFile := filepath.Join(migDir, "0001_init.sql")
	if err := os.WriteFile(migFile, []byte("CREATE TABLE items (id bigint PRIMARY KEY);\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	runGit("add", ".")
	runGit("commit", "-m", "init")
	runGit("checkout", "-b", "feat/delete-last")
	if err := os.Remove(migFile); err != nil {
		t.Fatal(err)
	}

	scriptAbs, err := filepath.Abs(filepath.Join("scripts", "check-migrations.sh"))
	if err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command("sh", scriptAbs, "migrations")
	cmd.Dir = repo
	cmd.Env = append(os.Environ(), "BASE_REF=main")
	out, err := cmd.CombinedOutput()
	if err == nil {
		t.Fatalf("check-migrations.sh passed after deleting the last merged migration:\n%s", out)
	}
	if !strings.Contains(string(out), "0001_init.sql: removed") {
		t.Fatalf("unexpected error output:\n%s", out)
	}
}
