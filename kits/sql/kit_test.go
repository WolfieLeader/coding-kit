package sql

import (
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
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

// reported matches a check of the kit's own that the code reports by name.
var reported = regexp.MustCompile(`Report\([^"\n]*"([a-z0-9-]+)"`)

// TestEveryOwnCheckIsDeclared holds that each name the code reports is in
// checks.yaml, where its reason and message are, and that checks.yaml
// declares no check nothing reports.
func TestEveryOwnCheckIsDeclared(t *testing.T) {
	t.Parallel()

	k := load(t)

	files, err := filepath.Glob("*.go")
	if err != nil {
		t.Fatal(err)
	}

	used := map[string]bool{}

	for _, file := range files {
		data, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}

		for _, m := range reported.FindAllStringSubmatch(string(data), -1) {
			used[m[1]] = true
		}
	}

	for name := range used {
		if !slices.ContainsFunc(k.Own, func(r Rule) bool { return r.Rule == name }) {
			t.Errorf("the code reports %s, which checks.yaml does not declare", name)
		}
	}

	for _, r := range k.Own {
		if !used[r.Rule] {
			t.Errorf("checks.yaml declares %s, which nothing reports", r.Rule)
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

func TestParseProject(t *testing.T) {
	t.Parallel()

	k := load(t)

	tests := []struct {
		name, data, err string
		postgres        int
	}{
		{"no section", "go:\n  role: cli\n", "", 18},
		{"an empty section", "sql: {}\n", "", 18},
		{"PostgreSQL 19", "sql:\n  postgres: 19\n", "", 19},
		{"PostgreSQL 17", "sql:\n  postgres: 17\n", "sql.postgres is 17", 0},
		{"a release squawk does not know", "sql:\n  postgres: 20\n", "sql.postgres is 20", 0},
		{"an unknown field", "sql:\n  pg_version: 18\n", "field pg_version not found", 0},
		{"an exception", "sql:\n  exceptions:\n    - rule: ban-drop-table\n      path: ^migrations/002_x\\.sql$\n      why: The table was never read.\n", "", 18},
		{"an exception of an own check", "sql:\n  exceptions:\n    - rule: drizzle-bigint\n      path: ^db/schema\\.ts$\n      why: The column mirrors a 32-bit id from a partner.\n", "", 18},
		{"a rule that is off", "sql:\n  exceptions:\n    - rule: prefer-robust-stmts\n      path: ^a\\.sql$\n      why: The file runs once.\n", "no rule the SQL kit has on", 0},
		{"no path", "sql:\n  exceptions:\n    - rule: ban-drop-table\n      why: The table was never read.\n", "path is missing", 0},
		{"a path for every file", "sql:\n  exceptions:\n    - rule: ban-drop-table\n      path: .*\n      why: The table was never read.\n", "matches every file", 0},
		{"no reason", "sql:\n  exceptions:\n    - rule: ban-drop-table\n      path: ^a\\.sql$\n", "why must say", 0},
		{"twice", "sql:\n  exceptions:\n    - rule: ban-drop-table\n      path: ^a\\.sql$\n      why: Once.  Here.\n    - rule: ban-drop-table\n      path: ^a\\.sql$\n      why: Twice over here.\n", "lifts the same", 0},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			p, err := k.ParseProject([]byte(tt.data), "agentic-kit.yaml")

			switch {
			case tt.err == "" && err != nil:
				t.Fatalf("parse: %v", err)
			case tt.err != "" && (err == nil || !strings.Contains(err.Error(), tt.err)):
				t.Fatalf("parse: %v, want an error with %q", err, tt.err)
			case tt.err == "" && p.Postgres != tt.postgres:
				t.Errorf("postgres is %d, want %d", p.Postgres, tt.postgres)
			}
		})
	}
}

// TestLift drops what an exception names, keeps the rest, and reports an
// exception that lifts nothing only to the step whose rules it names.
func TestLift(t *testing.T) {
	t.Parallel()

	k := load(t)

	p, err := k.ParseProject([]byte("sql:\n  exceptions:\n"+
		"    - rule: ban-drop-table\n      path: ^migrations/002_x\\.sql$\n      why: The table was never read.\n"+
		"    - rule: drizzle-bigint\n      path: ^db/schema\\.ts$\n      why: The column mirrors a 32-bit partner id.\n"), "agentic-kit.yaml")
	if err != nil {
		t.Fatal(err)
	}

	findings := []Finding{
		{File: "migrations/002_x.sql", Line: 4, Rule: "ban-drop-table"},
		{File: "migrations/003_y.sql", Line: 4, Rule: "ban-drop-table"},
	}

	kept, unused := p.Lift(findings, []string{"ban-drop-table"})
	if len(kept) != 1 || kept[0].File != "migrations/003_y.sql" || len(unused) != 0 {
		t.Errorf("kept %v, unused %v: want 003 kept and every exception of the step used", kept, unused)
	}

	if _, unused = p.Lift(nil, []string{"drizzle-bigint"}); len(unused) != 1 || !strings.Contains(unused[0].Error(), "sql exception 2 lifts nothing") {
		t.Errorf("unused %v, want exception 2 reported", unused)
	}
}

// TestCheckMigrationsScriptParity ensures scripts/check-migrations.sh stays in
// sync with squawk.yaml and catches deleting the last merged migration.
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
			// check-migrations.sh runs squawk directly without a separate Go transaction checker,
			// so ban-concurrent-index-creation-in-transaction stays enabled in the script.
			var kept []string
			for name := range strings.SplitSeq(args[i+1], ",") {
				if name != "ban-concurrent-index-creation-in-transaction" {
					kept = append(kept, name)
				}
			}
			wantExc = strings.Join(kept, ",")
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
