import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Verifies that every repository-configured shell hook command in `.claude/settings.json` and
 * `.codex/config.toml` actually executes `agent-guard` cleanly: allows a benign command (exit 0)
 * and blocks a destructive command (exit 2). Prevents hook config drift from silently breaking
 * or disabling local agent hooks.
 */

interface HookCheck {
  readonly label: string;
  readonly command: string;
  readonly env: NodeJS.ProcessEnv;
}

function extractHookCommands(repoRoot: string): readonly HookCheck[] {
  const checks: HookCheck[] = [];

  const claudeSettings = JSON.parse(readFileSync(resolve(repoRoot, ".claude/settings.json"), "utf8")) as {
    readonly hooks?: Readonly<
      Record<string, readonly { readonly hooks?: readonly { readonly command?: string }[] }[]>
    >;
  };
  for (const [event, groups] of Object.entries(claudeSettings.hooks ?? {})) {
    for (const group of groups) {
      for (const hook of group.hooks ?? []) {
        if (hook.command !== undefined) {
          checks.push({
            label: `.claude/settings.json:${event}`,
            command: hook.command,
            env: { ...process.env, CLAUDE_PROJECT_DIR: repoRoot },
          });
        }
      }
    }
  }

  const codexToml = readFileSync(resolve(repoRoot, ".codex/config.toml"), "utf8");
  const cmdMatch = /\[\[hooks\.PreToolUse\.hooks\]\][\s\S]*?^\s*command\s*=\s*(?:"([^"]+)"|'([^']+)')/m.exec(codexToml);
  const codexCommand = cmdMatch?.[1] ?? cmdMatch?.[2];
  if (codexCommand === undefined) {
    throw new Error("check-hooks: failed to extract [[hooks.PreToolUse.hooks]] command from .codex/config.toml");
  }
  checks.push({
    label: ".codex/config.toml:PreToolUse",
    command: codexCommand,
    env: { ...process.env },
  });

  return checks;
}

function runHook(check: HookCheck, repoRoot: string, shellCommand: string): { readonly status: number; readonly stderr: string } {
  const payload = JSON.stringify({
    tool_name: "Bash",
    tool_input: { command: shellCommand },
    cwd: repoRoot,
  });
  const res = spawnSync("sh", ["-c", check.command], {
    cwd: repoRoot,
    env: check.env,
    input: payload,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
  });
  return { status: res.status ?? 1, stderr: res.stderr ?? "" };
}

function main(): void {
  const repoRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
  // Pre-warm the Go tool cache once so every hook probe finishes quickly.
  execFileSync("go", ["-C", "guard", "tool", "agent-guard", "--command", "git status"], {
    cwd: repoRoot,
    env: { ...process.env, GOWORK: "off" },
    stdio: "pipe",
  });

  const checks = extractHookCommands(repoRoot);
  if (checks.length < 3) {
    console.error(`check-hooks: expected at least 3 hook commands (2 .claude + 1 .codex), found ${String(checks.length)}`);
    process.exit(1);
  }

  let failed = 0;
  for (const check of checks) {
    const allowed = runHook(check, repoRoot, "git status");
    if (allowed.status !== 0) {
      failed += 1;
      console.error(`FAIL ${check.label}: benign command exited ${String(allowed.status)}: ${allowed.stderr.trim()}`);
      continue;
    }

    const blocked = runHook(check, repoRoot, "git push --force origin feat/x");
    if (blocked.status !== 2) {
      failed += 1;
      console.error(`FAIL ${check.label}: destructive command exited ${String(blocked.status)} (expected 2): ${blocked.stderr.trim()}`);
    }

    // Fail-closed proof + apply_patch (tool_input.command) parity for .codex/config.toml.
    if (check.label.startsWith(".codex/")) {
      const outside = mkdtempSync(join(tmpdir(), "coding-kit-hook-outside-"));
      try {
        const failClosed = runHook(check, outside, "git status");
        if (failClosed.status !== 2) {
          failed += 1;
          console.error(
            `FAIL ${check.label}: outside-repo invocation exited ${String(failClosed.status)} (expected fail-closed exit 2)`,
          );
        }
      } finally {
        rmSync(outside, { recursive: true, force: true });
      }

      const runApplyPatch = (patch: string): { readonly status: number; readonly stderr: string } => {
        const res = spawnSync("sh", ["-c", check.command], {
          cwd: repoRoot,
          env: check.env,
          input: JSON.stringify({ tool_name: "apply_patch", tool_input: { command: patch }, cwd: repoRoot }),
          encoding: "utf8",
          stdio: ["pipe", "pipe", "pipe"],
        });
        return { status: res.status ?? 1, stderr: res.stderr ?? "" };
      };

      const benignPatch = runApplyPatch("*** Begin Patch\n*** Update File: src/app.ts\n@@\n-a\n+b\n*** End Patch");
      if (benignPatch.status !== 0) {
        failed += 1;
        console.error(
          `FAIL ${check.label}: benign apply_patch exited ${String(benignPatch.status)}: ${benignPatch.stderr.trim()}`,
        );
      }

      const protectedPatch = runApplyPatch("*** Begin Patch\n*** Update File: .git/config\n@@\n-a\n+b\n*** End Patch");
      if (protectedPatch.status !== 2) {
        failed += 1;
        console.error(
          `FAIL ${check.label}: protected apply_patch exited ${String(protectedPatch.status)} (expected 2): ${protectedPatch.stderr.trim()}`,
        );
      }
    }
  }

  if (failed > 0) {
    process.exit(1);
  }
}

main();
