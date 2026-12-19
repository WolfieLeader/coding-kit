package main

import (
	"bytes"
	"encoding/json/v2"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/WolfieLeader/coding-kit/guard/hook"
)

// runAsGuard makes the test binary act as agent-guard, so the process tests
// run the real main without a separate build.
const runAsGuard = "AGENT_GUARD_TEST_RUN_MAIN"

func TestMain(m *testing.M) {
	if os.Getenv(runAsGuard) == "1" {
		main()
	}

	// The guard reads the home folder and runs git; give both an empty
	// home and no global or system git config.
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

// repo makes a git repository on branch, with a .env that .gitignore
// lists, and returns its directory.
func repo(t *testing.T, branch string) string {
	t.Helper()

	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}

	if out, err := exec.CommandContext(t.Context(), "git", "init", "-q", "-b", branch, dir).CombinedOutput(); err != nil {
		t.Fatalf("git init: %v\n%s", err, out)
	}

	for name, content := range map[string]string{".gitignore": ".env\n", ".env": "API_TOKEN=not-a-real-token\n", "main.go": "package main\n"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}

	return dir
}

// claudeCode is a Claude Code hook payload for a shell tool
// (code.claude.com/docs/en/hooks).
func claudeCode(event, tool, cwd, command string) string {
	p := map[string]any{
		"session_id":      "00000000-0000-0000-0000-000000000000",
		"transcript_path": "/tmp/transcript.jsonl",
		"cwd":             cwd,
		"permission_mode": "default",
		"hook_event_name": event,
		"tool_name":       tool,
		"tool_input":      map[string]any{"command": command, "description": "test"},
		"tool_use_id":     "toolu_01",
	}
	if event == "PreSkillShellCommand" {
		p["command_name"] = "release-notes"
		p["command_source"] = "projectSettings"
		p["invoked_by"] = "user"
	}

	return marshal(p)
}

// codex is a Codex PreToolUse payload (developers.openai.com/codex/hooks).
func codex(cwd string, command any) string {
	return marshal(map[string]any{
		"session_id":      "00000000-0000-0000-0000-000000000000",
		"transcript_path": nil,
		"cwd":             cwd,
		"hook_event_name": "PreToolUse",
		"model":           "gpt-5-codex",
		"permission_mode": "default",
		"turn_id":         "turn-1",
		"tool_name":       "Bash",
		"tool_use_id":     "call_1",
		"tool_input":      map[string]any{"command": command},
	})
}

func fileCall(tool, cwd string, input map[string]any) string {
	return marshal(map[string]any{
		"session_id":      "00000000-0000-0000-0000-000000000000",
		"transcript_path": "/tmp/transcript.jsonl",
		"cwd":             cwd,
		"permission_mode": "default",
		"hook_event_name": "PreToolUse",
		"tool_name":       tool,
		"tool_input":      input,
		"tool_use_id":     "toolu_01",
	})
}

func marshal(v any) string {
	b, err := json.Marshal(v, json.Deterministic(true))
	if err != nil {
		return err.Error()
	}

	return string(b)
}

type cliCase struct {
	name    string
	args    []string
	stdin   string
	code    int
	stderr  string
	workDir string
}

func cliCases(t *testing.T) []cliCase {
	t.Helper()

	onMain, feat := repo(t, "main"), repo(t, "feat/x")
	env := feat + "/.env"

	return []cliCase{
		{name: "claude code allows", stdin: claudeCode("PreToolUse", "Bash", feat, "git commit -m x"), code: 0},
		{name: "claude code blocks", stdin: claudeCode("PreToolUse", "Bash", feat, "git push --force"), code: 2, stderr: "agent-guard [git]: git push --force"},
		{name: "claude code uses cwd", stdin: claudeCode("PreToolUse", "Bash", onMain, "git push"), code: 2, stderr: "pushes to main"},
		{name: "skill command allows", stdin: claudeCode("PreSkillShellCommand", "Bash", feat, "git log --oneline -5"), code: 0},
		{name: "skill command blocks", stdin: claudeCode("PreSkillShellCommand", "Bash", feat, "gh pr merge 12 --squash"), code: 2, stderr: "agent-guard [github]: gh pr merge"},
		{name: "skill command uses cwd", stdin: claudeCode("PreSkillShellCommand", "Bash", onMain, "git push -u origin HEAD"), code: 2, stderr: "pushes to main"},
		{name: "skill PowerShell blocks", stdin: claudeCode("PreSkillShellCommand", "PowerShell", feat, "Get-ChildItem"), code: 2, stderr: "cannot check PowerShell"},
		{name: "PowerShell tool blocks", stdin: claudeCode("PreToolUse", "PowerShell", feat, "Remove-Item -Recurse C:\\"), code: 2, stderr: "cannot check PowerShell"},
		{name: "Monitor command blocks", stdin: claudeCode("PreToolUse", "Monitor", feat, "tail -f .env"), code: 2, stderr: "agent-guard [secrets]"},
		{name: "Monitor command allows", stdin: claudeCode("PreToolUse", "Monitor", feat, "tail -f app.log"), code: 0},
		{name: "codex allows", stdin: codex(feat, "go test ./..."), code: 0},
		{name: "codex blocks", stdin: codex(feat, "rm -rf ~"), code: 2, stderr: "agent-guard [rm]"},
		{name: "codex uses cwd", stdin: codex(onMain, "git push origin HEAD"), code: 2, stderr: "pushes to main"},
		{name: "codex grep reads ignored .env", stdin: codex(feat, "grep -rn TODO ."), code: 2, stderr: "grep reads .env"},
		{
			name: "claude grep skips ignored .env", args: []string{"--grep-skips-ignored"},
			stdin: claudeCode("PreToolUse", "Bash", feat, "grep -rn TODO ."), code: 0,
		},
		{name: "codex rg skips ignored .env", stdin: codex(feat, "rg --hidden TODO"), code: 0},
		{name: "argument list blocks", stdin: codex(feat, []string{"git", "push", "--force"}), code: 2, stderr: "git push --force"},
		{name: "argument list is quoted", stdin: codex(feat, []string{"echo", "rm -rf /"}), code: 0},
		{name: "other tool allowed", stdin: `{"hook_event_name":"PreToolUse","tool_name":"WebFetch","tool_input":{"url":"https://example.com"}}`, code: 0},
		{name: "Read of .env blocks", stdin: fileCall("Read", feat, map[string]any{"file_path": env}), code: 2, stderr: "agent-guard [secrets]: Read of " + env},
		{name: "Read of a relative path uses cwd", stdin: fileCall("Read", feat, map[string]any{"file_path": "sub/../.env.local"}), code: 2, stderr: "a secret file"},
		{name: "Read of a template allows", stdin: fileCall("Read", feat, map[string]any{"file_path": feat + "/.env.example"}), code: 0},
		{name: "Read of a source file allows", stdin: fileCall("Read", feat, map[string]any{"file_path": feat + "/main.go"}), code: 0},
		{name: "NotebookRead of a key blocks", stdin: fileCall("NotebookRead", feat, map[string]any{"notebook_path": feat + "/server.key"}), code: 2, stderr: "NotebookRead of"},
		{name: "Grep of .env blocks", stdin: fileCall("Grep", feat, map[string]any{"pattern": "TOKEN", "path": env}), code: 2, stderr: "Grep of"},
		{name: "Grep glob blocks", stdin: fileCall("Grep", feat, map[string]any{"pattern": "TOKEN", "glob": ".env*"}), code: 2, stderr: "picks secret files"},
		{name: "Grep of the repo allows", stdin: fileCall("Grep", feat, map[string]any{"pattern": "TODO", "path": feat}), code: 0},
		{name: "Grep without a path allows", stdin: fileCall("Grep", feat, map[string]any{"pattern": "TODO"}), code: 0},
		{name: "Edit of .env blocks", stdin: fileCall("Edit", feat, map[string]any{"file_path": env, "old_string": "a", "new_string": "b"}), code: 2, stderr: "agent-guard [secrets]: Edit of " + env},
		{name: "Edit of server.key blocks", stdin: fileCall("Edit", feat, map[string]any{"file_path": feat + "/server.key", "old_string": "a", "new_string": "b"}), code: 2, stderr: "agent-guard [secrets]"},
		{name: "Edit of source file allows", stdin: fileCall("Edit", feat, map[string]any{"file_path": feat + "/main.go", "old_string": "a", "new_string": "b"}), code: 0},
		{name: "Write of settings blocks", stdin: fileCall("Write", feat, map[string]any{"file_path": feat + "/.claude/settings.json", "content": "{}"}), code: 2, stderr: "agent-guard [self-protection]"},
		{name: "Write of .codex blocks", stdin: fileCall("Write", feat, map[string]any{"file_path": feat + "/.codex/config.toml", "content": ""}), code: 2, stderr: "agent-guard [self-protection]"},
		{name: "Write of .githooks blocks", stdin: fileCall("Write", feat, map[string]any{"file_path": feat + "/.githooks/pre-commit", "content": ""}), code: 2, stderr: "agent-guard [self-protection]"},
		{name: "Write of .git blocks", stdin: fileCall("Write", feat, map[string]any{"file_path": feat + "/.git/config", "content": ""}), code: 2, stderr: "agent-guard [self-protection]"},
		{name: "Write of guard blocks", stdin: fileCall("Write", feat, map[string]any{"file_path": feat + "/guard/git.go", "content": ""}), code: 2, stderr: "agent-guard [self-protection]"},
		{name: "Write of source file allows", stdin: fileCall("Write", feat, map[string]any{"file_path": feat + "/main.go", "content": "package main\n"}), code: 0},
		{name: "MultiEdit of guard blocks", stdin: fileCall("MultiEdit", feat, map[string]any{"file_path": feat + "/guard/guard.go", "edits": []any{}}), code: 2, stderr: "agent-guard [self-protection]"},
		{name: "MultiEdit per-edit path blocks", stdin: fileCall("MultiEdit", feat, map[string]any{"edits": []any{map[string]any{"file_path": feat + "/.githooks/pre-push"}}}), code: 2, stderr: "agent-guard [self-protection]"},
		{name: "MultiEdit of source file allows", stdin: fileCall("MultiEdit", feat, map[string]any{"file_path": feat + "/main.go", "edits": []any{}}), code: 0},
		{name: "Glob allows", stdin: fileCall("Glob", feat, map[string]any{"pattern": "**/.env"}), code: 0},
		{name: "Read with a number path blocks", stdin: `{"tool_name":"Read","tool_input":{"file_path":7}}`, code: 2, stderr: "parse tool_input of Read"},
		{name: "bad JSON blocks", stdin: `{bad`, code: 2, stderr: "parse hook JSON"},
		{name: "empty stdin blocks", stdin: "", code: 2, stderr: "empty hook payload"},
		{name: "blank stdin blocks", stdin: " \n", code: 2, stderr: "empty hook payload"},
		{name: "missing command blocks", stdin: `{"tool_name":"Bash","tool_input":{}}`, code: 2, stderr: "no tool_input.command"},
		{name: "missing tool_input blocks", stdin: `{"tool_name":"Bash"}`, code: 2, stderr: "no tool_input.command"},
		{name: "null command blocks", stdin: `{"tool_name":"Bash","tool_input":{"command":null}}`, code: 2, stderr: "no tool_input.command"},
		{name: "number command blocks", stdin: `{"tool_name":"Bash","tool_input":{"command":7}}`, code: 2, stderr: "neither a string"},
		{name: "empty command blocks", stdin: `{"tool_name":"Bash","tool_input":{"command":"  "}}`, code: 2, stderr: "the command is empty"},
		{name: "missing tool name is checked", stdin: `{"tool_input":{"command":"git push --force"}}`, code: 2, stderr: "git push --force"},
		{name: "unparsable command blocks", stdin: claudeCode("PreToolUse", "Bash", feat, `echo "unterminated`), code: 2, stderr: "agent-guard [parse]"},
		{name: "direct allows", args: []string{"--command", "git status"}, code: 0, workDir: feat},
		{name: "direct blocks", args: []string{"--command", "git push"}, code: 2, stderr: "pushes to main", workDir: onMain},
		{name: "direct empty blocks", args: []string{"--command", ""}, code: 2, stderr: "the command is empty"},
		{name: "unknown flag blocks", args: []string{"--nope"}, code: 2, stderr: "agent-guard [usage]"},
		{name: "help blocks", args: []string{"-h"}, code: 2, stderr: "agent-guard [usage]"},
		{name: "extra argument blocks", args: []string{"--command", "ls", "extra"}, code: 2, stderr: "agent-guard [usage]"},
	}
}

// TestProcess pipes payloads into the real binary and checks its exit code
// and stderr, as Claude Code and Codex see them.
func TestProcess(t *testing.T) {
	t.Parallel()

	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}

	for _, tc := range cliCases(t) {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			cmd := exec.CommandContext(t.Context(), exe, tc.args...)
			cmd.Env = append(os.Environ(), runAsGuard+"=1")
			cmd.Dir = tc.workDir
			cmd.Stdin = strings.NewReader(tc.stdin)

			var stdout, stderr bytes.Buffer

			cmd.Stdout, cmd.Stderr = &stdout, &stderr

			code := 0
			if err := cmd.Run(); err != nil {
				exit, ok := errors.AsType[*exec.ExitError](err)
				if !ok {
					t.Fatal(err)
				}

				code = exit.ExitCode()
			}

			checkResult(t, tc, code, stderr.String())

			if stdout.Len() > 0 {
				t.Errorf("stdout = %q, want nothing", stdout.String())
			}
		})
	}
}

func checkResult(t *testing.T, tc cliCase, code int, stderr string) {
	t.Helper()

	if code != tc.code {
		t.Fatalf("exit %d, want %d (stderr %q)", code, tc.code, stderr)
	}

	switch {
	case tc.code == 0 && stderr != "":
		t.Errorf("stderr = %q, want nothing", stderr)
	case tc.code == 2 && strings.Count(stderr, "\n") != 1:
		t.Errorf("stderr = %q, want one line", stderr)
	case !strings.Contains(stderr, tc.stderr):
		t.Errorf("stderr = %q, want it to contain %q", stderr, tc.stderr)
	}
}

// TestRunInProcess covers the same cases through run, for coverage.
func TestRunInProcess(t *testing.T) {
	t.Parallel()

	for _, tc := range cliCases(t) {
		if tc.workDir != "" {
			continue
		}

		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			var stderr bytes.Buffer

			code := hook.Run(t.Context(), tc.args, strings.NewReader(tc.stdin), &stderr)
			checkResult(t, tc, code, stderr.String())
		})
	}
}

func TestOversizedPayloadBlocks(t *testing.T) {
	t.Parallel()

	var stderr bytes.Buffer

	big := strings.NewReader(`{"tool_name":"Bash","tool_input":{"command":"` + strings.Repeat("a", hook.MaxPayload) + `"}}`)
	if code := hook.Run(t.Context(), nil, big, &stderr); code != hook.Block || !strings.Contains(stderr.String(), "larger than") {
		t.Errorf("run() = %d, stderr %q; want %d and a size error", code, stderr.String(), hook.Block)
	}
}
