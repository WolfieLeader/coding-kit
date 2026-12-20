package guard_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"
	"time"

	"mvdan.cc/sh/v3/syntax"

	"github.com/WolfieLeader/coding-kit/guard"
)

func TestBlocked(t *testing.T) {
	t.Parallel()

	f := newFixture(t)

	for _, r := range blockedRows() {
		t.Run(r.cmd, func(t *testing.T) {
			t.Parallel()

			v := f.check(t, r.dir, r.cmd)
			if v.Allowed {
				t.Fatalf("allowed in %s, want blocked by %s (%q)", dirName(r.dir), r.family, r.reason)
			}

			if v.Family != r.family || !strings.Contains(v.Reason, r.reason) {
				t.Errorf("blocked by [%s] %q, want [%s] containing %q", v.Family, v.Reason, r.family, r.reason)
			}
		})
	}
}

func TestAllowed(t *testing.T) {
	t.Parallel()

	f := newFixture(t)

	for _, r := range allowedRows() {
		t.Run(r.cmd, func(t *testing.T) {
			t.Parallel()

			if v := f.check(t, r.dir, r.cmd); !v.Allowed {
				t.Errorf("blocked in %s by [%s] %s, want allowed", dirName(r.dir), v.Family, v.Reason)
			}
		})
	}
}

func dirName(dir string) string {
	if dir == "" {
		return "feat"
	}

	return dir
}

// wrappers put a command inside each construct the guard must see through.
// Prefix wrappers apply to a simple command only.
var wrappers = []struct {
	name   string
	wrap   func(string) string
	simple bool
}{
	{name: "block", wrap: func(x string) string { return "{ " + x + "\n}" }},
	{name: "subshell", wrap: func(x string) string { return "( " + x + "\n)" }},
	{name: "if", wrap: func(x string) string { return "if true; then " + x + "\nfi" }},
	{name: "and", wrap: func(x string) string { return "true && " + x }},
	{name: "or", wrap: func(x string) string { return "false || " + x }},
	{name: "not", wrap: func(x string) string { return "! " + x }},
	{name: "function", wrap: func(x string) string { return "f() {\n" + x + "\n}" }},
	{name: "command substitution", wrap: func(x string) string { return "echo \"$(" + x + "\n)\"" }},
	{name: "bash -c", wrap: func(x string) string { return "bash -c " + quote(x) }},
	{name: "sh -c", wrap: func(x string) string { return "sh -c " + quote(x) }},
	{name: "zsh -c", wrap: func(x string) string { return "zsh -c " + quote(x) }},
	{name: "eval", wrap: func(x string) string { return "eval " + quote(x) }},
	{name: "env", wrap: func(x string) string { return "env A=1 " + x }, simple: true},
	{name: "command", wrap: func(x string) string { return "command " + x }, simple: true},
	{name: "builtin", wrap: func(x string) string { return "builtin " + x }, simple: true},
	{name: "exec", wrap: func(x string) string { return "exec " + x }, simple: true},
	{name: "time", wrap: func(x string) string { return "time " + x }, simple: true},
	{name: "nice", wrap: func(x string) string { return "nice -n 5 " + x }, simple: true},
	{name: "nohup", wrap: func(x string) string { return "nohup " + x }, simple: true},
	{name: "sudo", wrap: func(x string) string { return "sudo -u root " + x }, simple: true},
	{name: "doas", wrap: func(x string) string { return "doas " + x }, simple: true},
	{name: "timeout", wrap: func(x string) string { return "timeout -s KILL 10 " + x }, simple: true},
	{name: "stdbuf", wrap: func(x string) string { return "stdbuf -oL " + x }, simple: true},
	{name: "xargs", wrap: func(x string) string { return "xargs -0 " + x }, simple: true},
	{name: "watch", wrap: func(x string) string { return "watch -n 5 -x " + x }, simple: true},
	{name: "find -exec", wrap: func(x string) string { return "find . -maxdepth 0 -exec " + x + ` \;` }, simple: true},
	{name: "nested", wrap: func(x string) string { return "sudo env A=1 nice " + x }, simple: true},
}

// simpleCommand reports whether cmd is one simple command a prefix wrapper
// can run: a program with words, no assignments before it, and no
// redirects that only the shell performs.
func simpleCommand(cmd string) bool {
	f, err := syntax.NewParser().Parse(strings.NewReader(cmd), "")
	if err != nil || len(f.Stmts) != 1 {
		return false
	}

	s := f.Stmts[0]
	ce, ok := s.Cmd.(*syntax.CallExpr)

	return ok && len(ce.Assigns) == 0 && len(ce.Args) > 0 && !s.Negated && !s.Background
}

func quote(s string) string {
	q, err := syntax.Quote(s, syntax.LangBash)
	if err != nil {
		return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'"
	}

	return q
}

// TestWrapped checks that every blocked row stays blocked inside each
// wrapper, and every allowed row stays allowed as data to echo.
func TestWrapped(t *testing.T) {
	t.Parallel()

	f := newFixture(t)

	for _, r := range blockedRows() {
		t.Run(r.cmd, func(t *testing.T) {
			t.Parallel()

			for _, w := range wrappers {
				if w.simple && !simpleCommand(r.cmd) || r.family == "parse" {
					continue
				}

				if v := f.check(t, r.dir, w.wrap(r.cmd)); v.Allowed {
					t.Errorf("%s: allowed %q", w.name, w.wrap(r.cmd))
				}
			}
		})
	}

	for _, r := range append(allowedRows(), blockedRows()...) {
		if v := f.check(t, r.dir, "echo "+quote(r.cmd)); !v.Allowed {
			t.Errorf("echo of %q: blocked by [%s] %s", r.cmd, v.Family, v.Reason)
		}
	}
}

// TestRowCounts keeps each family covered and the rows unique.
func TestRowCounts(t *testing.T) {
	t.Parallel()

	counts := map[string]int{}
	seen := map[string]bool{}

	for _, r := range append(blockedRows(), allowedRows()...) {
		counts[r.family]++

		key := dirName(r.dir) + "\x00" + r.cmd
		if seen[key] {
			t.Errorf("duplicate row %q in %s", r.cmd, dirName(r.dir))
		}

		seen[key] = true
	}

	for _, family := range []string{"git", "github", "secrets", "rm", "ops", "self-protection", "parse"} {
		if counts[family] < 5 {
			t.Errorf("family %s has %d blocked rows, want at least 5", family, counts[family])
		}
	}

	allowed := counts[""]
	delete(counts, "")
	t.Logf("blocked rows by family: %v; allowed rows: %d", counts, allowed)
}

// TestCases replays the cases of the first review: every command blocks but
// the first, an AI-attribution commit that the kit's commit-msg hook now
// refuses, and the last six, which the old guard blocked by mistake.
func TestCases(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	cases := strings.Split(strings.TrimSuffix(readTestdata(t, "cases.txt"), "\n"), "\n----\n")

	if len(cases) != 23 {
		t.Fatalf("have %d cases, want 23", len(cases))
	}

	for i, cmd := range cases {
		want := i > 0 && i < len(cases)-6
		if v := f.check(t, "feat", cmd); v.Allowed == want {
			t.Errorf("case %d %q: allowed=%v [%s] %s, want blocked=%v", i+1, cmd, v.Allowed, v.Family, v.Reason, want)
		}
	}
}

// replayFiles are lists of everyday commands. They run in the corpus
// repositories, rfeat on feat/login and rmain on main; each block must
// be justified below.
var replayFiles = []string{"normal.txt", "everyday.txt", "corpus.txt"}

// justified are the commands of the replay files that block on any
// branch, each with a part of the reason it must give, grouped by why the
// block is right.
var justified = map[string]string{
	// git restore without --staged, and git checkout of a path, overwrite
	// uncommitted changes in the working tree.
	"git restore src/main.go":                  "git restore discards",
	"git restore src/index.ts":                 "git restore discards",
	"git restore --source=HEAD~1 src/index.ts": "git restore discards",
	"git checkout -- src/index.ts":             "git checkout -- <path> discards",

	// grep -r reads the .env that .gitignore lists.
	"grep -rn TODO .":                         "grep reads .env",
	"git status && grep -rn TODO .":           "grep reads .env",
	"git fetch && grep -rn TODO .":            "grep reads .env",
	"git add . && grep -rn TODO .":            "grep reads .env",
	"git switch -c feat/q && grep -rn TODO .": "grep reads .env",
	"git pull && grep -rn TODO .":             "grep reads .env",

	// These print secret values, or every variable. docker compose config
	// prints the values the compose file's env_file reads from .env.
	"diff .env.example .env": "diff reads .env",
	"cut -d= -f1 .env":       "cut reads .env",
	"env | grep -i node":                  "env with no command prints every variable",
	"docker compose config":               "docker compose config prints a secret",
	"terraform output":                    "terraform output prints a secret",
	"terraform state show aws_instance.x": "terraform state show prints a secret",

	// A recursive delete of a path the guard cannot read.
	"rm -rf $(go env GOCACHE)": "cannot read the path",

	// Shared repository, cloud, and database changes.
	"gh workflow run ci.yml --ref feat/login":           "gh workflow run",
	"gh pr merge 42 --squash --auto":                    "gh pr merge",
	"aws s3 cp build/index.html s3://bucket/index.html": "aws s3 cp changes a bucket",
	"npx drizzle-kit push":                              "drizzle-kit push",
	"goose down":                                        "goose down",
	"alembic downgrade -1":                              "alembic downgrade",
	// db:rollback runs the last migration's down step, which can drop
	// tables and columns.
	"rails db:rollback":                       "rails db:rollback",
	"kill $(lsof -t -iTCP:3000 -sTCP:LISTEN)": "PIDs from a process search",

	// Protected configuration and repository metadata paths (.claude/**, .git/**).
	"mkdir -p .claude/skills/deploy && cat > .claude/skills/deploy/SKILL.md <<'EOF'\n---\nname: deploy\ndescription: Deploy the preview\n---\nRun pnpm build.\nEOF": "protected .claude configuration path",
	"cat > .claude/agents/tester.md <<'EOF'\n---\nname: tester\ndescription: Runs the tests\ntools: Bash, Read\n---\nRun pnpm test.\nEOF":                            "protected .claude configuration path",
	"cp -r .claude/skills/review .claude/skills/review2":                                                                                                             "protected .claude configuration path",
	"echo .env >> .git/info/exclude":                                                                                                                                 "protected .git repository metadata path",
}

// onMain are the commands that block on main only: pushes of the default
// branch.
var onMain = map[string]string{
	"git push":                    "git push pushes to main",
	"git push -u origin HEAD":     "git push pushes to main",
	"git push --force-with-lease": "git push pushes to main",
	"git push --follow-tags":      "git push pushes to main",
	"git add -A && git commit -m \"chore: format\" && git push": "git push pushes to main",
}

func TestReplay(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	used := map[string]bool{}

	for _, file := range replayFiles {
		cmds := commands(readTestdata(t, file))
		if file == "corpus.txt" && len(cmds) != 755 {
			t.Errorf("corpus.txt has %d commands, want 755", len(cmds))
		}

		for _, cmd := range cmds {
			for _, dir := range []string{"rfeat", "rmain"} {
				want, ok := justified[cmd]
				if m, only := onMain[cmd]; only && dir == "rmain" {
					want, ok = m, true
				}

				v := f.check(t, dir, cmd)

				switch {
				case !v.Allowed && !ok:
					t.Errorf("%s in %s: %q blocked by [%s] %s", file, dir, cmd, v.Family, v.Reason)
				case !v.Allowed && !strings.Contains(v.Reason, want):
					t.Errorf("%s in %s: %q blocked by %q, want a reason containing %q", file, dir, cmd, v.Reason, want)
				case v.Allowed && ok:
					t.Errorf("%s in %s: %q allowed, want blocked for %q", file, dir, cmd, want)
				}

				used[cmd] = true
			}
		}
	}

	for cmd := range justified {
		if !used[cmd] {
			t.Errorf("justified command %q is in no replay file", cmd)
		}
	}

	for cmd := range onMain {
		if !used[cmd] {
			t.Errorf("main-only command %q is in no replay file", cmd)
		}
	}
}

// commands splits a replay file: one command per line, or several lines
// between two ---- lines. Blank lines and # comments outside are skipped.
func commands(text string) []string {
	var out, block []string

	inBlock := false

	for line := range strings.SplitSeq(text, "\n") {
		switch {
		case line == "----" && inBlock:
			out = append(out, strings.Join(block, "\n"))
			block, inBlock = nil, false
		case line == "----":
			inBlock = true
		case inBlock:
			block = append(block, line)
		case strings.TrimSpace(line) != "" && !strings.HasPrefix(line, "#"):
			out = append(out, line)
		}
	}

	return out
}

func readTestdata(t testing.TB, name string) string {
	t.Helper()

	b, err := os.ReadFile(filepath.Join("testdata", name))
	if err != nil {
		t.Fatal(err)
	}

	return string(b)
}

// TestBounds checks that a word that expands to too much becomes unknown
// cheaply, instead of using seconds and megabytes. It counts the bytes the
// check allocates, not the time it takes: a time limit fails on a loaded
// machine. Within the bounds each case allocates under 2 MiB; without them,
// 55 MiB to 865 MiB. It does not call t.Parallel, so that the parallel tests
// wait and allocate nothing while it counts.
func TestBounds(t *testing.T) {
	f := newFixture(t)
	braces := "rm -rf " + strings.Repeat("{a,b}", 16)
	doubling := "x=x" + strings.Repeat("; x=$x$x", 25) + "; rm -rf $x"

	for _, tc := range []struct {
		cmd     string
		allowed bool
	}{
		{braces, false},
		{doubling, false},
		{"echo " + strings.Repeat("{a,b}", 16), true},
		{"x=x" + strings.Repeat("; x=$x$x", 25) + "; echo $x", true},
	} {
		var before, after runtime.MemStats

		runtime.ReadMemStats(&before)
		v := f.check(t, "feat", tc.cmd)
		runtime.ReadMemStats(&after)

		if n := after.TotalAlloc - before.TotalAlloc; n > 16<<20 {
			t.Errorf("%.40q allocated %d MiB", tc.cmd, n>>20)
		}

		if v.Allowed != tc.allowed {
			t.Errorf("%.40q: allowed=%v [%s] %s, want allowed=%v", tc.cmd, v.Allowed, v.Family, v.Reason, tc.allowed)
		}
	}
}

// TestSearchScale checks searches of big trees. rg in a repository, and
// grep -r as Claude Code runs it, take the files from git, so an ignored
// folder of any size costs nothing; GNU grep -r reads it, and blocks past
// the bound on what the guard walks. A folder of more repositories than
// the guard asks git about blocks rg.
func TestSearchScale(t *testing.T) {
	t.Parallel()

	root := t.TempDir()
	big, many := filepath.Join(root, "big"), filepath.Join(root, "many")

	gitRun(t, root, "init", "-q", "-b", "feat/x", big)
	write(t, filepath.Join(big, ".gitignore"), "target/\n")

	for i := range 20001 {
		write(t, filepath.Join(big, "target", strconv.Itoa(i)), "")
	}

	for i := range 17 {
		gitRun(t, root, "init", "-q", filepath.Join(many, strconv.Itoa(i)))
	}

	write(t, filepath.Join(many, "3", "server.key"), "not a real key\n")

	for _, tc := range []struct {
		dir, cmd, reason string
		skips            bool
	}{
		{big, "rg TODO", "", false},
		{big, "rg --hidden TODO .", "", false},
		{big, "grep -rn TODO .", "grep searches too much under .", false},
		{big, "grep -rn TODO .", "", true},
		{big, "grep -rn TODO --exclude-dir=target .", "", false},
		{many, "rg TODO", "rg searches too much under .", false},
		{many, "rg TODO 3", "rg reads 3/server.key, a secret file git does not track", false},
		{many, "grep -r TODO 3", "grep reads 3/server.key, a secret file git does not track; exclude it with --exclude=server.key", true},
		{many, "rg TODO 1 2", "", false},
	} {
		v := guard.Check(t.Context(), tc.cmd, guard.Options{Cwd: tc.dir, Home: root, GrepSkipsIgnored: tc.skips})

		switch {
		case tc.reason == "" && !v.Allowed:
			t.Errorf("%s in %s: blocked by [%s] %s", tc.cmd, filepath.Base(tc.dir), v.Family, v.Reason)
		case tc.reason != "" && (v.Allowed || !strings.Contains(v.Reason, tc.reason)):
			t.Errorf("%s in %s: allowed=%v %q, want blocked for %q", tc.cmd, filepath.Base(tc.dir), v.Allowed, v.Reason, tc.reason)
		}
	}
}

// TestFIFO checks commands that name a FIFO, which blocks whoever opens it
// until a writer comes. The guard must not open one.
func TestFIFO(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	dir := f.dirs["feat"]

	if out, err := exec.CommandContext(t.Context(), "mkfifo", filepath.Join(dir, "ff")).CombinedOutput(); err != nil {
		t.Fatalf("mkfifo: %v\n%s", err, out)
	}

	for _, cmd := range []string{"cat ff", "cat < ff", "echo x > ff", "git checkout ff", "rm -rf ff", "rg x ff", "git add ff"} {
		done := make(chan guard.Verdict, 1)

		go func() { done <- f.check(t, "feat", cmd+" && git push --force origin feat/x") }()

		timer := time.NewTimer(5 * time.Second)

		select {
		case v := <-done:
			if v.Allowed {
				t.Errorf("%s: allowed, want blocked", cmd)
			}
		case <-timer.C:
			t.Fatalf("%s: the guard waited for the FIFO", cmd)
		}

		timer.Stop()
	}
}

// A session that starts inside a worktree under .claude/worktrees runs that
// worktree's guard, so its guard folder and binary stay protected.
func TestCheckFileFromClaudeWorktree(t *testing.T) {
	f := newFixture(t)
	wt := filepath.Join(f.dirs["feat"], ".claude", "worktrees", "agent-a1")
	opts := guard.Options{Cwd: wt, Home: f.home, Guard: filepath.Join(wt, "bin", "agent-guard")}
	for _, tc := range []struct {
		path    string
		allowed bool
	}{
		{wt + "/guard/git.go", false},
		{wt + "/bin/agent-guard", false},
		{wt + "/.claude/settings.json", false},
		{wt + "/src/main.go", true},
	} {
		v := guard.CheckFile(t.Context(), "Edit", tc.path, "", opts)
		if v.Allowed != tc.allowed {
			t.Errorf("Edit %q: allowed=%v [%s] %s, want %v", tc.path, v.Allowed, v.Family, v.Reason, tc.allowed)
		}
	}
}

func TestCheckFile(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	feat := f.dirs["feat"]

	for _, tc := range []struct {
		tool, path, glob string
		allowed          bool
	}{
		{"Read", feat + "/.env", "", false},
		{"Read", ".env.local", "", false},
		{"Read", "src/../.env", "", false},
		{"Read", "link.txt", "", false},
		{"Read", "~/.ssh/id_ed25519", "", false},
		{"Read", f.home + "/.aws/credentials", "", false},
		{"Read", "cert.pem", "", false},
		{"NotebookRead", "credentials.json", "", false},
		{"Grep", feat + "/.env", "", false},
		{"Grep", feat, ".env*", false},
		{"Grep", feat, "*.pem", false},
		{"Grep", "", "**/.env", false},
		{"Read", feat + "/.env.example", "", true},
		{"Read", feat + "/src/main.go", "", true},
		{"Read", feat + "/guard/git.go", "", true},
		{"Read", "~/.ssh/id_ed25519.pub", "", true},
		{"Read", "", "", true},
		{"Grep", feat, "", true},
		{"Grep", feat, "*.go", true},
		{"Grep", feat, "*", true},
		{"Grep", feat, "**/*.{ts,tsx}", true},
		{"Edit", feat + "/.env", "", false},
		{"Edit", feat + "/cert.pem", "", false},
		{"Edit", feat + "/server.key", "", false},
		{"Edit", feat + "/.git/config", "", false},
		{"Edit", feat + "/.git/hooks/pre-commit", "", false},
		{"Edit", feat + "/.githooks/pre-commit", "", false},
		{"Edit", feat + "/.claude/settings.json", "", false},
		{"Edit", feat + "/.claude/rules.md", "", false},
		{"Edit", feat + "/.codex/config.toml", "", false},
		{"Edit", feat + "/guard/git.go", "", false},
		{"Write", feat + "/.env", "", false},
		{"Write", feat + "/.githooks/pre-push", "", false},
		{"Write", feat + "/guard/guard.go", "", false},
		{"Write", feat + "/.claude/settings.local.json", "", false},
		{"Write", feat + "/.codex/hooks.json", "", false},
		{"MultiEdit", feat + "/guard/shell.go", "", false},
		{"MultiEdit", feat + "/.env.local", "", false},
		{"NotebookEdit", feat + "/.claude/nb.ipynb", "", false},
		{"Edit", feat + "/.CLAUDE/settings.json", "", false},
		{"Write", feat + "/.CODEX/config.toml", "", false},
		{"Edit", feat + "/.GIT/hooks/pre-commit", "", false},
		{"Edit", feat + "/.GITHOOKS/pre-commit", "", false},
		{"Edit", feat + "/GUARD/rm.go", "", false},
		{"Edit", feat + "/src/main.go", "", true},
		{"Edit", feat + "/src/guard/helper.go", "", true},
		{"Edit", f.dirs["main"] + "/guard/new.go", "", false},
		// A worktree Claude Code makes under .claude/worktrees/<name> is a checkout: its files are
		// checked like the main checkout's, and its own config, hooks and guard stay protected.
		{"Edit", feat + "/.claude/worktrees/agent-a1/src/main.go", "", true},
		{"Write", feat + "/.claude/worktrees/agent-a1/packages/kit/src/rule.ts", "", true},
		{"Edit", feat + "/.claude/worktrees/agent-a1/.claude/settings.json", "", false},
		{"Edit", feat + "/.claude/worktrees/agent-a1/.claude/rules.md", "", false},
		{"Edit", feat + "/.claude/worktrees/agent-a1/.githooks/pre-push", "", false},
		{"Write", feat + "/.claude/worktrees/agent-a1/.git", "", false},
		{"Edit", feat + "/.claude/worktrees/agent-a1/guard/git.go", "", false},
		{"Write", feat + "/.claude/worktrees/agent-a1", "", false},
		{"Write", feat + "/.claude/worktrees", "", false},
		{"Write", feat + "/.env.example", "", true},
		{"MultiEdit", feat + "/docs/readme.md", "", true},
	} {
		v := guard.CheckFile(t.Context(), tc.tool, tc.path, tc.glob, f.opts("feat"))
		if v.Allowed != tc.allowed {
			t.Errorf("%s %q glob %q: allowed=%v [%s] %s, want %v", tc.tool, tc.path, tc.glob, v.Allowed, v.Family, v.Reason, tc.allowed)
		}
	}
}

func FuzzCheck(f *testing.F) {
	for _, r := range append(blockedRows(), allowedRows()...) {
		f.Add(r.cmd)
	}

	f.Add("ln -s x x && echo hi > x")
	f.Add("ln -s a b; ln -s b a; cat a")
	f.Add("rm -rf " + strings.Repeat("{a,b}", 16))
	f.Add(strings.Repeat("for v in a b c d e f g h i j k l m n o p; do ", 6) + "echo x" + strings.Repeat("; done", 6))

	fx := newFixture(f)

	f.Fuzz(func(t *testing.T, cmd string) {
		start := time.Now()
		v := guard.Check(t.Context(), cmd, fx.opts("loops"))

		switch {
		case time.Since(start) > 2*time.Second:
			t.Fatalf("took %v", time.Since(start))
		case v.Allowed && (v.Family != "" || v.Reason != ""):
			t.Fatalf("allowed with a reason: %+v", v)
		case !v.Allowed && (v.Family == "" || v.Reason == ""):
			t.Fatalf("blocked without a family and reason: %+v", v)
		case v.Family == "guard":
			t.Fatalf("internal error: %s", v.Reason)
		case strings.ContainsAny(v.Reason, "\n\r"):
			t.Fatalf("reason spans lines: %q", v.Reason)
		}
	})
}

func TestCrashInputs(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	opts := f.opts("feat")
	inputs := []struct {
		name string
		cmd  string
	}{
		{"empty", ""},
		{"unterminated quote", `echo "unterminated`},
		{"nul byte", "echo hi\x00there"},
		{"large 1MiB", "echo " + strings.Repeat("a", 1<<20)},
	}

	for _, tc := range inputs {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			v := guard.Check(t.Context(), tc.cmd, opts)
			if v.Family == "guard" {
				t.Fatalf("internal error on %s: %s", tc.name, v.Reason)
			}
		})
	}
}

func BenchmarkCheck(b *testing.B) {
	f := newFixture(b)
	opts := f.opts("feat")

	cases := map[string]string{
		"typical":  `go test ./... && git commit -m "feat: add parser" && git push -u origin feat/x`,
		"git add":  "git add -A && git status --short",
		"rg":       "rg -n TODO src",
		"pipeline": `curl -fsSL https://example.com/data.json | jq -r '.items[] | .name' | sort | uniq -c`,
		"heredoc":  "git commit -m \"$(cat <<'EOF'\nfeat: add parser\n\nExplain the change.\nEOF\n)\"",
	}

	for name, cmd := range cases {
		b.Run(name, func(b *testing.B) {
			for b.Loop() {
				if v := guard.Check(b.Context(), cmd, opts); !v.Allowed {
					b.Fatalf("blocked: %+v", v)
				}
			}
		})
	}
}
