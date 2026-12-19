import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import process from "node:process";

/**
 * Standard exit codes for agent- and CI-friendly CLIs.
 *
 * - `0` OK
 * - `1` Runtime / transient failure
 * - `2` Invalid usage / arguments
 * - `3` Safety / policy block (for example, destructive action without `--apply`)
 * - `130` Interrupted (`SIGINT`)
 */
export const EXIT_CODE = {
  OK: 0,
  ERROR: 1,
  USAGE: 2,
  BLOCKED: 3,
  INTERRUPTED: 130,
} as const;

export type ExitCode = (typeof EXIT_CODE)[keyof typeof EXIT_CODE];

export type CliMode = {
  /** Machine-readable JSON emitted exclusively to `stdout`. */
  readonly json: boolean;
  /** Preview mutations without changing state (`true` by default unless `--apply` is passed). */
  readonly dryRun: boolean;
  /** Explicit confirmation required to execute destructive or stateful changes. */
  readonly apply: boolean;
  /** True when `stdout` is an interactive TTY and not redirected or running under CI. */
  readonly interactive: boolean;
  /** Positional and flag arguments remaining after extracting global flags. */
  readonly rest: readonly string[];
};

export type ParseCliModeOptions = {
  readonly isTTY?: boolean;
  readonly env?: Readonly<Record<string, string | undefined>>;
};

/**
 * Parse agent-safe global CLI flags:
 * - `--json` forces structured JSON on `stdout` (progress goes to `stderr`).
 * - `--apply` opts in to state changes; otherwise `dryRun` defaults to `true`.
 * - `--dry-run` always wins over `--apply` if both appear.
 * - Non-TTY or `CI` environments disable prompts automatically (`interactive: false`).
 */
export function parseCliMode(argv: readonly string[], options: ParseCliModeOptions = {}): CliMode {
  let json = false;
  let explicitDryRun = false;
  let apply = false;
  const rest: string[] = [];

  let passthrough = false;
  for (const arg of argv) {
    if (passthrough) {
      rest.push(arg);
      continue;
    }
    if (arg === "--") {
      passthrough = true;
      continue;
    }
    if (arg === "--json") {
      json = true;
    } else if (arg === "--dry-run") {
      explicitDryRun = true;
    } else if (arg === "--apply") {
      apply = true;
    } else {
      rest.push(arg);
    }
  }

  const env = options.env ?? process.env;
  const isTTY = options.isTTY ?? Boolean(process.stdout.isTTY);
  const inCi = Boolean(env["CI"] && env["CI"] !== "0" && env["CI"] !== "false");
  const dryRun = explicitDryRun || !apply;

  return {
    json,
    dryRun,
    apply: !dryRun,
    interactive: isTTY && !inCi && !json,
    rest,
  };
}

export type BoundedOutput = {
  readonly text: string;
  readonly truncated: boolean;
  readonly totalLines: number;
  readonly shownLines: number;
};

/**
 * Bound multi-line CLI output so an agent context window is never flooded,
 * appending a deterministic drill-down pointer when lines are omitted.
 */
export function formatBoundedLines(
  lines: readonly string[],
  options: { readonly maxLines?: number; readonly drillDownCommand?: string } = {},
): BoundedOutput {
  const maxLines = Math.max(1, options.maxLines ?? 50);
  if (lines.length <= maxLines) {
    return {
      text: lines.join("\n"),
      truncated: false,
      totalLines: lines.length,
      shownLines: lines.length,
    };
  }

  const head = lines.slice(0, maxLines);
  const omitted = lines.length - maxLines;
  const pointer =
    options.drillDownCommand === undefined
      ? `... (${String(omitted)} more lines omitted)`
      : `... (${String(omitted)} more lines omitted; inspect full output with: ${options.drillDownCommand})`;

  return {
    text: [...head, pointer].join("\n"),
    truncated: true,
    totalLines: lines.length,
    shownLines: maxLines,
  };
}

export type CliStreams = {
  readonly stdout: (chunk: string) => void;
  readonly stderr: (chunk: string) => void;
};

const defaultStreams: CliStreams = {
  stdout: (chunk) => {
    process.stdout.write(chunk);
  },
  stderr: (chunk) => {
    process.stderr.write(chunk);
  },
};

/**
 * Keep `stdout` strictly parseable when `--json` is enabled:
 * progress/diagnostics always route to `stderr`, and final data routes to `stdout`.
 */
export function createCliOutput(mode: Pick<CliMode, "json">, streams: CliStreams = defaultStreams) {
  return {
    progress(message: string): void {
      streams.stderr(`${message}\n`);
    },
    result(payload: unknown, humanText?: string): void {
      if (mode.json) {
        streams.stdout(`${JSON.stringify(payload)}\n`);
        return;
      }
      streams.stdout(`${humanText ?? JSON.stringify(payload, null, 2)}\n`);
    },
    error(message: string, code: ExitCode = EXIT_CODE.ERROR, details?: Record<string, unknown>): ExitCode {
      if (mode.json) {
        streams.stdout(
          `${JSON.stringify({ ...(details ?? {}), ok: false, exitCode: code, error: message })}\n`,
        );
      } else {
        streams.stderr(`error: ${message}\n`);
      }
      return code;
    },
  };
}

export type UndoEntry = {
  readonly timestamp: string;
  readonly action: string;
  readonly target: string;
  readonly undoCommand: string;
};

/**
 * Append a reversible audit entry (JSONL) before/after a stateful `--apply` operation
 * so every automated mutation leaves a concrete recovery command.
 */
export function recordUndoEntry(journalPath: string, entry: Omit<UndoEntry, "timestamp">): UndoEntry {
  const fullEntry: UndoEntry = {
    timestamp: new Date().toISOString(),
    ...entry,
  };
  mkdirSync(path.dirname(journalPath), { recursive: true });
  appendFileSync(journalPath, `${JSON.stringify(fullEntry)}\n`, "utf8");
  return fullEntry;
}
