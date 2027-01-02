import { createHash } from "node:crypto";
import {
  appendFileSync,
  closeSync,
  constants,
  fstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import process from "node:process";
import { setTimeout as wait } from "node:timers/promises";
import { isatty } from "node:tty";

import { type EnvSource, isCi } from "./env.ts";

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
  readonly env?: EnvSource;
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

  const isTTY = options.isTTY ?? isatty(process.stdout.fd);
  const dryRun = explicitDryRun || !apply;

  return {
    json,
    dryRun,
    apply: !dryRun,
    interactive: isTTY && !isCi(options.env) && !json,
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
        streams.stdout(`${JSON.stringify({ ...details, ok: false, exitCode: code, error: message })}\n`);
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

export type WriteOutcome<T> =
  /** `value` is what the read back found. */
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly stage: "write" | "verify";
      /** True when nobody knows if the write landed. False when the read back found another value. */
      readonly unverified: boolean;
      readonly error: unknown;
    };

export type WriteOnceOptions<T> = {
  /** Makes the change, and returns what it meant to store. */
  readonly write: () => T | Promise<T>;
  /** Asks the other side what it has now. This is a read, so it can go through `retryRead`. */
  readonly readBack: (written: T) => T | Promise<T>;
  readonly equals: (written: T, stored: T) => boolean;
};

/**
 * Make a change once, and believe it only when it reads back.
 *
 * A write that timed out may have landed, so a second one can charge twice. This never sends it again, and a failure
 * is a value and no exception: a retry around it has nothing to catch. Look before you run the command again.
 * For a write that has to be retried, send an idempotency key that the other side checks.
 */
export async function writeOnceVerify<T>(options: WriteOnceOptions<T>): Promise<WriteOutcome<T>> {
  let written: T;
  try {
    written = await options.write();
  } catch (error) {
    return { ok: false, stage: "write", unverified: true, error };
  }
  try {
    const value = await options.readBack(written);
    if (options.equals(written, value)) return { ok: true, value };
    const error = new Error("the value that was read back is not the one that was written");
    return { ok: false, stage: "verify", unverified: false, error };
  } catch (error) {
    return { ok: false, stage: "verify", unverified: true, error };
  }
}

const MAX_RETRY_DELAY_MS = 5_000;

export type RetryReadOptions = {
  /** Attempts, the first one included (default: 3). */
  readonly maxAttempts?: number;
  /** The first wait (default: 250). Each one after it is twice as long, up to five seconds. */
  readonly baseDelayMs?: number;
  /** Custom sleep implementation for deterministic tests. */
  readonly sleep?: (ms: number) => Promise<unknown>;
};

/** Try a read again when it fails. Only a read: a change goes through `writeOnceVerify`. */
export async function retryRead<T>(read: () => Promise<T>, options: RetryReadOptions = {}): Promise<T> {
  const { maxAttempts = 3, baseDelayMs = 250, sleep = wait } = options;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await read();
    } catch (error) {
      if (!(attempt < maxAttempts)) throw error;
      await sleep(Math.min(MAX_RETRY_DELAY_MS, baseDelayMs * 2 ** (attempt - 1)));
    }
  }
}

export type ConfigSchema<T extends object> = {
  /** Plain data: each read gets a copy of its own. */
  readonly defaults: T;
  /** One for each key. It returns the value, or throws: `z.number().parse` fits. */
  readonly parse: { readonly [K in keyof T]-?: (value: unknown) => T[K] };
};

export type LenientConfig<T> = {
  readonly config: T;
  /** Keys of the file that `config` leaves out: a bad value, or a name that the schema doesn't know. */
  readonly droppedKeys: readonly string[];
  /** False when the text is no JSON object, and `config` is all defaults. */
  readonly readable: boolean;
  /** The copy of the original, when something was lost. Without one, a save would erase it. */
  readonly backup: string | undefined;
};

/**
 * Read a settings file that a person edits. A bad value costs that setting and not the start: it gets its default,
 * and `droppedKeys` says so. Show that, or the person wonders why the setting does nothing.
 *
 * When something is lost and you pass `configPath`, the original goes to a file beside it, `<configPath>.unreadable-`
 * and a number made from its text. So no copy replaces another one, and a file that stays broken has one copy.
 * For the environment of a server use `env.ts`, which does stop the start.
 */
export function parseLenientConfig<T extends object>(
  raw: string,
  schema: ConfigSchema<T>,
  configPath?: string,
): LenientConfig<T> {
  const config = structuredClone(schema.defaults);
  const values = parseJsonObject(raw);
  const droppedKeys: string[] = [];
  for (const [key, value] of Object.entries(values ?? {})) {
    // An editor reads `$schema`, and not the app.
    if (!takeKey(config, schema, key, value) && key !== "$schema") droppedKeys.push(key);
  }
  const readable = values !== undefined;
  const isWhole = readable && droppedKeys.length === 0;
  return { config, droppedKeys, readable, backup: isWhole ? undefined : backUp(raw, configPath) };
}

function parseJsonObject(raw: string): object | undefined {
  try {
    // Some editors on Windows start a file with a mark that is no JSON.
    const value: unknown = JSON.parse(raw.replace(/^\uFEFF/, ""));
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/** Puts one setting of the file into the config, and says if it could. */
function takeKey<T extends object>(config: T, { parse }: ConfigSchema<T>, key: string, value: unknown): boolean {
  if (!isKeyOf(parse, key)) return false;
  try {
    Object.assign(config, { [key]: parse[key](value) });
    return true;
  } catch {
    return false;
  }
}

function isKeyOf<T extends object>(of: T, key: PropertyKey): key is keyof T {
  return Object.hasOwn(of, key);
}

function backUp(raw: string, configPath: string | undefined): string | undefined {
  if (configPath === undefined) return undefined;
  const backup = `${configPath}.unreadable-${createHash("sha256").update(raw).digest("hex").slice(0, 12)}`;
  return writeNew(backup, raw) || isSaved(raw, backup) ? backup : undefined;
}

/** Never over a file or a link that is there. For its owner only: settings can hold a token. */
function writeNew(file: string, text: string): boolean {
  try {
    writeFileSync(file, text, { encoding: "utf8", flag: "wx", mode: 0o600 });
    return true;
  } catch {
    return false;
  }
}

/** An earlier start wrote the same copy, all of it. Opens with O_NOFOLLOW to avoid symlink races. */
function isSaved(raw: string, backup: string): boolean {
  let fd: number | undefined;
  try {
    fd = openSync(backup, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    return fstatSync(fd).isFile() && readFileSync(fd, "utf8") === raw;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
