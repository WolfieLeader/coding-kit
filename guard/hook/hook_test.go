package hook_test

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/WolfieLeader/coding-kit/guard/hook"
)

func TestApplyPatchHook(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, ".git"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(dir, ".claude"), 0o755); err != nil {
		t.Fatal(err)
	}

	cases := []struct {
		name      string
		payload   string
		wantCode  int
		wantError string
	}{
		{
			name: "blocks protected settings in object input",
			payload: `{"tool_name":"apply_patch","cwd":` + jsonStr(dir) +
				`,"tool_input":{"input":"*** Begin Patch\n*** Update File: .claude/settings.json\n@@\n-a\n+b\n*** End Patch"}}`,
			wantCode:  hook.Block,
			wantError: "self-protection",
		},
		{
			name: "blocks case-folded protected settings",
			payload: `{"tool_name":"apply_patch","cwd":` + jsonStr(dir) +
				`,"tool_input":{"patch":"*** Begin Patch\n*** Update File: .CLAUDE/SETTINGS.JSON\n@@\n-a\n+b\n*** End Patch"}}`,
			wantCode:  hook.Block,
			wantError: "self-protection",
		},
		{
			name: "blocks raw string tool_input targeting .git/config",
			payload: `{"tool_name":"apply_patch","cwd":` + jsonStr(dir) +
				`,"tool_input":"*** Begin Patch\n*** Update File: .GIT/config\n@@\n-a\n+b\n*** End Patch"}`,
			wantCode:  hook.Block,
			wantError: "self-protection",
		},
		{
			name: "blocks Move to protected .githooks path",
			payload: `{"tool_name":"apply_patch","cwd":` + jsonStr(dir) +
				`,"tool_input":{"input":"*** Begin Patch\n*** Update File: src/a.ts\n*** Move to: .GITHOOKS/pre-commit\n@@\n-a\n+b\n*** End Patch"}}`,
			wantCode:  hook.Block,
			wantError: "self-protection",
		},
		{
			name: "blocks editing secret .env",
			payload: `{"tool_name":"apply_patch","cwd":` + jsonStr(dir) +
				`,"tool_input":{"input":"*** Begin Patch\n*** Add File: .env\n+SECRET=1\n*** End Patch"}}`,
			wantCode:  hook.Block,
			wantError: "secrets",
		},
		{
			name: "fails closed on unrecognizable empty apply_patch",
			payload: `{"tool_name":"apply_patch","cwd":` + jsonStr(dir) +
				`,"tool_input":{"unknown_field":"something"}}`,
			wantCode:  hook.Block,
			wantError: "apply_patch payload has no recognizable file paths",
		},
		{
			name: "allows normal source file patch",
			payload: `{"tool_name":"apply_patch","cwd":` + jsonStr(dir) +
				`,"tool_input":{"input":"*** Begin Patch\n*** Update File: src/app.ts\n@@\n-old\n+new\n*** End Patch"}}`,
			wantCode: hook.Allow,
		},
		{
			name: "allows context line mentioning Update File in a normal doc patch",
			payload: `{"tool_name":"apply_patch","cwd":` + jsonStr(dir) +
				`,"tool_input":{"input":"*** Begin Patch\n*** Update File: docs/notes.md\n@@\n *** Update File: .claude/settings.json\n+extra line\n*** End Patch"}}`,
			wantCode: hook.Allow,
		},
		{
			name: "blocks when input is benign but patch targets protected path",
			payload: `{"tool_name":"apply_patch","cwd":` + jsonStr(dir) +
				`,"tool_input":{"input":"*** Begin Patch\n*** Update File: src/ok.ts\n@@\n+a\n*** End Patch","patch":"*** Begin Patch\n*** Update File: .claude/settings.json\n@@\n+b\n*** End Patch"}}`,
			wantCode:  hook.Block,
			wantError: "self-protection",
		},
		{
			name: "allows real Codex tool_input.command patch on normal source file",
			payload: `{"tool_name":"apply_patch","cwd":` + jsonStr(dir) +
				`,"tool_input":{"command":"*** Begin Patch\n*** Update File: src/app.ts\n@@\n-old\n+new\n*** End Patch"}}`,
			wantCode: hook.Allow,
		},
		{
			name: "blocks real Codex tool_input.command patch on protected path",
			payload: `{"tool_name":"apply_patch","cwd":` + jsonStr(dir) +
				`,"tool_input":{"command":"*** Begin Patch\n*** Update File: .git/config\n@@\n-a\n+b\n*** End Patch"}}`,
			wantCode:  hook.Block,
			wantError: "self-protection",
		},
		{
			name: "blocks indented header outside hunk in tool_input.command",
			payload: `{"tool_name":"apply_patch","cwd":` + jsonStr(dir) +
				`,"tool_input":{"command":"*** Begin Patch\n  *** Add File: .git/hooks/pre-commit\n+#!/bin/sh\n*** End Patch"}}`,
			wantCode:  hook.Block,
			wantError: "git hook",
		},
		{
			name: "blocks indented header after a benign file hunk in multi-file patch",
			payload: `{"tool_name":"apply_patch","cwd":` + jsonStr(dir) +
				`,"tool_input":{"command":"*** Begin Patch\n*** Update File: src/app.ts\n@@\n-a\n+b\n  *** Add File: .git/hooks/pre-commit\n+#!/bin/sh\n*** End Patch"}}`,
			wantCode:  hook.Block,
			wantError: "git hook",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			var stderr bytes.Buffer
			got := hook.Run(t.Context(), nil, strings.NewReader(tc.payload), &stderr)
			if got != tc.wantCode {
				t.Fatalf("exit=%d (stderr=%q), want %d", got, stderr.String(), tc.wantCode)
			}
			if tc.wantError != "" && !strings.Contains(stderr.String(), tc.wantError) {
				t.Fatalf("stderr=%q, want substring %q", stderr.String(), tc.wantError)
			}
		})
	}
}

func jsonStr(s string) string {
	return `"` + strings.ReplaceAll(strings.ReplaceAll(s, `\`, `\\`), `"`, `\"`) + `"`
}
