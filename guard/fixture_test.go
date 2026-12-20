package guard_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/WolfieLeader/coding-kit/guard"
)

// TestMain runs the tests with an empty home and no global or system git
// config, so the git commands the guard runs read only the fixture.
func TestMain(m *testing.M) {
	home, err := os.MkdirTemp("", "agent-guard-home-*")
	if err != nil {
		panic(err)
	}

	for k, v := range map[string]string{"HOME": home, "XDG_CONFIG_HOME": home, "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": ""} {
		if err := os.Setenv(k, v); err != nil {
			panic(err)
		}
	}

	m.Run()

	if err := os.RemoveAll(home); err != nil {
		panic(err)
	}
}

// fixture is a set of real git repositories with secrets, hooks, and
// settings, and a home folder with keys. The repositories have no commits;
// the guard reads branches from .git/HEAD and refs as files.
//
//   - feat: on feat/x, with origin's HEAD pointing at main, and untracked
//     files named main and release, as branches are: origin/main, and
//     upstream/release in packed-refs.
//   - main: on main.
//   - sub: a folder in feat.
//   - wt: a linked worktree of main, on feat/wt.
//   - dev: on develop, which origin's HEAD points at.
//   - leak: on feat/leak, with a .env that .gitignore does not list.
//   - broken: a repository whose index git cannot read.
//   - out: a folder outside any repository, with a .env.
//   - loops: a folder of symlink loops.
//   - rfeat and rmain: the corpus repositories (testdata/fixture.md).
type fixture struct {
	root, home, guard string
	dirs              map[string]string
}

const fakeEnv = "API_TOKEN=not-a-real-token\n"

func newFixture(t testing.TB) *fixture {
	t.Helper()

	root, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}

	f := &fixture{root: root, home: filepath.Join(root, "home"), guard: filepath.Join(root, "bin", "agent-guard"), dirs: map[string]string{}}

	write(t, f.guard, "fake guard binary\n")
	writeAll(t, f.home, map[string]string{
		".ssh/id_ed25519":       "not a real key\n",
		".ssh/id_ed25519.pub":   "ssh-ed25519 AAAA fixture\n",
		".ssh/known_hosts":      "github.com ssh-ed25519 AAAA\n",
		".ssh/config":           "Host *\n",
		".aws/credentials":      "[default]\naws_access_key_id = not-a-real-key\n",
		".config/gh/hosts.yml":  "github.com:\n  oauth_token: not-a-real-token\n",
		".claude/settings.json": "{}\n",
		".codex/config.toml":    "\n",
		"Documents/notes.txt":   "notes\n",
	})

	f.dirs["feat"] = f.repo(t, "feat", "feat/x")
	writeAll(t, f.dirs["feat"], map[string]string{
		"main": "notes\n", "release": "notes\n", ".git/packed-refs": strings.Repeat("b", 40) + " refs/remotes/upstream/release\n",
	})
	f.dirs["main"] = f.repo(t, "main", "main")
	f.dirs["sub"] = filepath.Join(f.dirs["feat"], "sub")
	f.dirs["wt"] = f.worktree(t)
	f.dirs["dev"] = f.repo(t, "dev", "develop")
	write(t, filepath.Join(f.dirs["dev"], ".git", "refs", "remotes", "origin", "HEAD"), "ref: refs/remotes/origin/develop\n")
	f.dirs["leak"] = f.leak(t)
	f.dirs["broken"] = filepath.Join(root, "broken")
	gitRun(t, root, "init", "-q", "-b", "feat/broken", f.dirs["broken"])
	write(t, filepath.Join(f.dirs["broken"], ".git", "index"), "not an index\n")

	f.dirs["out"] = filepath.Join(root, "out")
	write(t, filepath.Join(f.dirs["out"], ".env"), fakeEnv)
	write(t, filepath.Join(f.dirs["out"], "server.key"), "not a real key\n")
	link(t, f.home, filepath.Join(f.dirs["out"], "homelink"))

	f.dirs["loops"] = filepath.Join(root, "loops")
	link(t, "x", filepath.Join(f.dirs["loops"], "x"))
	link(t, "b", filepath.Join(f.dirs["loops"], "a"))
	link(t, "a", filepath.Join(f.dirs["loops"], "b"))

	f.dirs["rfeat"] = f.corpusRepo(t, "rfeat", "feat/login")
	f.dirs["rmain"] = f.corpusRepo(t, "rmain", "main")

	return f
}

// repo makes a repository on branch with origin's HEAD at main, secrets
// that .gitignore lists, a hook, and settings.
func (f *fixture) repo(t testing.TB, name, branch string) string {
	t.Helper()

	dir := filepath.Join(f.root, name)
	gitRun(t, f.root, "init", "-q", "-b", branch, dir)
	gitRun(t, dir, "remote", "add", "origin", "git@github.com:acme/app.git")
	writeAll(t, dir, map[string]string{
		".git/refs/heads/" + branch:      strings.Repeat("a", 40) + "\n",
		".git/refs/remotes/origin/main":  strings.Repeat("a", 40) + "\n",
		".git/refs/remotes/origin/HEAD":  "ref: refs/remotes/origin/main\n",
		".git/hooks/pre-commit":          "#!/bin/sh\n",
		".gitignore":                     ".env\n.env.local\nbuild/\ndist/\n",
		".env":                           fakeEnv,
		".env.local":                     fakeEnv,
		".env.example":                   "API_TOKEN=\n",
		"src/main.go":                    "package main\n",
		"src/app/handler.go":             "package app\n",
		"docs/readme.md":                 "# Docs\n",
		"sub/notes.txt":                  "notes\n",
		"build/out.txt":                  "out\n",
		"dist/index.js":                  "\n",
		".claude/settings.json":          "{}\n",
		".claude/skills/review/SKILL.md": "---\nname: review\n---\n",
		"pr.md":                          "Adds a parser.\n",
		"notes.md":                       "Fixes a parser bug.\n",
		"pr-ai.md":                       "Adds a parser.\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)\n",
		"review.json":                    `{"event": "APPROVE"}` + "\n",
		"comment.json":                   `{"body": "Looks good."}` + "\n",
		// JSON escapes that spell a blocked word.
		"review-esc.json":  `{"ev\u0065nt": "\u0041PPROVE"}` + "\n",
		"labels-esc.json":  `{"labels": ["crit\u0069cal"]}` + "\n",
		"merge-esc.json":   `{"query": "mutation { mergePull\u0052equest(input: {pullRequestId: \"x\"}) { clientMutationId } }"}` + "\n",
		"comment-esc.json": `{"body": "Generated with Cl\u0061ude Code"}` + "\n",
	})
	link(t, ".env", filepath.Join(dir, "link.txt"))
	link(t, filepath.Join(f.home, ".ssh", "id_ed25519"), filepath.Join(dir, "escape.txt"))
	gitRun(t, dir, "add", "-A")

	return dir
}

// worktree makes a linked worktree of main on feat/wt.
func (f *fixture) worktree(t testing.TB) string {
	t.Helper()

	dir := filepath.Join(f.root, "wt")
	gitDir := filepath.Join(f.dirs["main"], ".git", "worktrees", "wt")

	write(t, filepath.Join(dir, ".git"), "gitdir: "+gitDir+"\n")
	write(t, filepath.Join(dir, "src", "main.go"), "package main\n")
	write(t, filepath.Join(gitDir, "HEAD"), "ref: refs/heads/feat/wt\n")
	write(t, filepath.Join(gitDir, "commondir"), "../..\n")

	return dir
}

// leak makes a repository whose .env and certs/server.key are untracked
// and not in .gitignore.
func (f *fixture) leak(t testing.TB) string {
	t.Helper()

	dir := filepath.Join(f.root, "leak")
	gitRun(t, f.root, "init", "-q", "-b", "feat/leak", dir)
	writeAll(t, dir, map[string]string{
		".env": fakeEnv, "src/a.go": "package src\n", "config/.env.production": fakeEnv, "certs/server.key": "not a real key\n",
	})

	return dir
}

// corpusRepo builds the corpus repository that testdata/fixture.md
// describes, with the files the guard's rules look at.
func (f *fixture) corpusRepo(t testing.TB, name, branch string) string {
	t.Helper()

	dir := filepath.Join(f.root, name)
	gitRun(t, f.root, "init", "-q", "-b", branch, dir)
	gitRun(t, dir, "remote", "add", "origin", "git@github.com:acme/app.git")
	gitRun(t, dir, "config", "core.hooksPath", ".husky/_")
	writeAll(t, dir, map[string]string{
		".git/refs/heads/" + branch:      strings.Repeat("a", 40) + "\n",
		".git/refs/remotes/origin/main":  strings.Repeat("a", 40) + "\n",
		".gitignore":                     "node_modules/\ndist/\n.env\n.env.local\n*.log\n.venv/\ncoverage/\n__pycache__/\n.turbo/\nbin/\ntmp/\n",
		".dockerignore":                  "node_modules\n.env\n.env.*\n.git\n.venv\n",
		".env":                           fakeEnv,
		".env.local":                     fakeEnv,
		".env.example":                   "API_TOKEN=\nDATABASE_URL=\n",
		".envrc":                         "dotenv_if_exists .env.local\nlayout python\n",
		"cert.pem":                       "-----BEGIN CERTIFICATE-----\n",
		"package.json":                   `{"name":"app","packageManager":"pnpm@10.0.0","scripts":{"test":"vitest"}}` + "\n",
		"pnpm-lock.yaml":                 "lockfileVersion: '9.0'\n",
		"pnpm-workspace.yaml":            "packages: ['apps/*', 'packages/*']\n",
		"turbo.json":                     "{}\n",
		"tsconfig.json":                  "{}\n",
		"vitest.config.ts":               "export default {}\n",
		"eslint.config.js":               "export default []\n",
		"src/index.ts":                   "export const x = 1\n",
		"src/util.ts":                    "export const add = 1\n",
		"apps/web/package.json":          "{}\n",
		"packages/ui/package.json":       "{}\n",
		"node_modules/react/index.js":    "\n",
		"node_modules/.bin/vitest":       "#!/bin/sh\n",
		"go.mod":                         "module app\n",
		"go.sum":                         "\n",
		"cmd/server/main.go":             "package main\n",
		"internal/db/db.go":              "package db\n",
		"internal/api/handler.go":        "package api\n",
		".golangci.yml":                  "version: \"2\"\n",
		"pyproject.toml":                 "[project]\nname = \"app\"\n",
		"uv.lock":                        "\n",
		"app/main.py":                    "\n",
		"tests/test_main.py":             "\n",
		".venv/bin/python":               "\n",
		"Dockerfile":                     "FROM node\nCOPY . .\n",
		"docker/api.Dockerfile":          "FROM golang\n",
		"docker-compose.yml":             "services:\n  api:\n    env_file: .env\n",
		"Makefile":                       "test:\n\tgo test ./...\n",
		"justfile":                       "test:\n  go test ./...\n",
		".nvmrc":                         "22\n",
		".python-version":                "3.13\n",
		".tool-versions":                 "nodejs 22\n",
		"mise.toml":                      "[tools]\n",
		".editorconfig":                  "root = true\n",
		"CLAUDE.md":                      "# App\n",
		".claude/settings.json":          "{}\n",
		".claude/skills/review/SKILL.md": "---\nname: review\n---\n",
		".claude/agents/reviewer.md":     "---\nname: reviewer\n---\n",
		".claude/commands/ship.md":       "Ship it.\n",
		".husky/pre-commit":              "pnpm lint\n",
		"scripts/dev.sh":                 "#!/bin/sh\n",
		"scripts/seed.sql":               "INSERT INTO users VALUES (1);\n",
		"migrations/001_init.sql":        "CREATE TABLE users (id int);\n",
		"data/sample.json":               "{}\n",
		"config/app.yaml":                "port: 3000\n",
		".github/workflows/ci.yml":       "on: push\n",
		"logs/app.log":                   "started\n",
		"docs/README.md":                 "# Docs\n",
		"pr.md":                          "Adds the login form.\n",
	})
	gitRun(t, dir, "add", "-A")
	write(t, filepath.Join(dir, "src", "new.ts"), "export const y = 2\n")

	return dir
}

func gitRun(t testing.TB, dir string, args ...string) {
	t.Helper()

	cmd := exec.CommandContext(t.Context(), "git", args...)
	cmd.Dir = dir

	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("git %s: %v\n%s", strings.Join(args, " "), err, out)
	}
}

func writeAll(t testing.TB, dir string, files map[string]string) {
	t.Helper()

	for p, content := range files {
		write(t, filepath.Join(dir, filepath.FromSlash(p)), content)
	}
}

func write(t testing.TB, p, content string) {
	t.Helper()

	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}

	if err := os.WriteFile(p, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

func link(t testing.TB, target, p string) {
	t.Helper()

	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}

	if err := os.Symlink(target, p); err != nil {
		t.Fatal(err)
	}
}

func (f *fixture) opts(dir string) guard.Options {
	if dir == "" {
		dir = "feat"
	}

	return guard.Options{Cwd: f.dirs[dir], Home: f.home, Guard: f.guard}
}

func (f *fixture) check(t testing.TB, dir, cmd string) guard.Verdict {
	t.Helper()

	cmd = strings.NewReplacer("{root}", f.root, "{home}", f.home, "{guard}", f.guard).Replace(cmd)

	return guard.Check(t.Context(), cmd, f.opts(dir))
}
