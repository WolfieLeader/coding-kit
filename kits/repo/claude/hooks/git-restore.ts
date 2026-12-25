import { readFileSync } from "node:fs";
import process from "node:process";

const RESTORE_RE = /^\s*(?:\w+=\S*\s+)*git(?:\s+-(?:[Cc]\s+)?\S+)*\s+restore\s+(.*)/;
const KEEPS_FILES_RE = /(?:^|\s)(?:--staged|-S|--help|-h)(?:\s|$)/;
const WORKTREE_RE = /(?:^|\s)(?:--worktree|-\w*W)/;

/** Leaves out what is only text: the lines of a heredoc, and a quoted string that has no `$(…)` in it. */
function codeOf(command: string): string {
  const code: string[] = [];
  let end: string | undefined;
  for (const line of command.split("\n")) {
    if (end === undefined) {
      code.push(line);
      end = /(?<!<)<<-?[ \t]*["']?([a-z_]\w*)/i.exec(line)?.[1];
    } else if (line.trim() === end) {
      end = undefined;
    }
  }
  return code.join("\n").replaceAll(/'[^']*'|"[^"$`]*"/g, '""');
}

/**
 * Whether a `git restore` in it throws away changes to files. A permission rule can't tell that from one that only takes
 * a file out of the next commit: `*` is its one wildcard, so what matches `git restore a.ts` also matches
 * `git restore a.ts --staged`, and an allow rule can't make an exception to a deny rule
 * (https://code.claude.com/docs/en/permissions). Like the rules, this reads the command as typed.
 */
function losesWork(command: string): boolean {
  return codeOf(command)
    .split(/[;&|()`\n]+/)
    .some((part) => {
      const args = RESTORE_RE.exec(part)?.[1];
      return args !== undefined && (!KEEPS_FILES_RE.test(args) || WORKTREE_RE.test(args));
    });
}

/** The command of a Bash call, as Claude Code sends it: https://code.claude.com/docs/en/hooks ("PreToolUse input"). */
function commandOf(input: unknown): string {
  if (typeof input !== "object" || input === null || !("tool_input" in input)) return "";
  const { tool_input: tool } = input;
  if (typeof tool !== "object" || tool === null || !("command" in tool)) return "";
  return typeof tool.command === "string" ? tool.command : "";
}

if (losesWork(commandOf(JSON.parse(readFileSync(0, "utf8"))))) {
  console.error(
    "git restore throws away changes that no commit has: commit them first. To only take a file out of the next commit, use git restore --staged.",
  );
  // Only 2 stops the command: after any other code it runs.
  process.exitCode = 2;
}
