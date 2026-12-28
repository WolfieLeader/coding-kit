import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { availableParallelism, constants, homedir } from "node:os";
import path from "node:path";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";

import { type SuiteLockOptions, SuiteLockTimeout, withSuiteLock } from "./suite-lock.ts";

export type Step = {
  readonly name: string;
  readonly program: string;
  readonly args: readonly string[];
  readonly cwd?: string;
  readonly heavy?: boolean;
  /** Runs under the machine-wide suite lock, so that parallel worktrees and repositories don't fight over CPU and RAM. */
  readonly suite?: boolean;
  /** Prints what a passing step says, also with --quiet. */
  readonly speaks?: boolean;
  /** The tool that the program starts, when it is a shell or a script. */
  readonly needs?: string;
  /** Without its program, or the tool that this needs, the step is skipped, and says so. Otherwise it fails. */
  readonly optional?: boolean;
  /** The name of an earlier step that must end first. */
  readonly after?: string;
};

type VerifyOptions = {
  readonly full: boolean;
  readonly fast: boolean;
  readonly quiet: boolean;
  readonly baseRef: string;
  readonly part?: string;
};

export function parseArgs(argv: readonly string[], env: NodeJS.ProcessEnv = process.env): VerifyOptions {
  let full = false;
  let fast = false;
  let quiet = false;
  let baseRef = env["VERIFY_BASE"] ?? "origin/main";
  let part: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? "";
    if (arg === "--full") {
      full = true;
    } else if (arg === "--fast") {
      fast = true;
    } else if (arg === "--quiet") {
      quiet = true;
    } else if (arg.startsWith("--base=")) {
      baseRef = arg.slice("--base=".length);
    } else if (arg.startsWith("--part=")) {
      part = arg.slice("--part=".length);
    } else if (arg === "--part" && argv[i + 1] !== undefined) {
      part = argv[i + 1];
      i += 1;
    } else if (arg !== "--") {
      // Ignored, a mistyped --full would run the small check and look like the big one.
      throw new Error(`verify: unknown option "${arg}"`);
    }
  }

  return {
    full,
    fast,
    quiet,
    baseRef,
    ...(part !== undefined && part.length > 0 ? { part } : {}),
  };
}

const MAX_FAILURE_LINES = 80;
/** What is kept of each stream of a step, far more than the lines that a failure shows. */
const MAX_OUTPUT_BYTES = 256 * 1024;

/** One lock for every repository on this computer that runs this script: their heavy steps share its cores and memory. */
export const SUITE_LOCK: SuiteLockOptions = { name: "verify-suite", timeoutMs: 10 * 60_000 };

/** Half of local cores (minimum 2) so developer machines stay responsive while agents run in parallel. */
export function localWorkerLimit(cpus: number = availableParallelism()): number {
  return cpus <= 2 ? 2 : Math.max(2, Math.floor(cpus / 2));
}

/** Quarter of local cores (minimum 2) for memory-heavy parallel builds such as `go test -race`. */
export function localGoPackages(cpus: number = availableParallelism()): number {
  return cpus <= 4 ? 2 : Math.max(2, Math.floor(cpus / 4));
}

export function buildStepEnv(
  baseEnv: NodeJS.ProcessEnv = process.env,
  options?: Pick<VerifyOptions, "full" | "baseRef">,
  cpus: number = availableParallelism(),
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...baseEnv };
  const res = spawnSync("git", ["rev-parse", "--local-env-vars"], { encoding: "utf8", env });
  if (res.status === 0) {
    for (const key of res.stdout
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean)) {
      delete env[key];
    }
  } else {
    delete env["GIT_DIR"];
    delete env["GIT_WORK_TREE"];
    delete env["GIT_INDEX_FILE"];
    delete env["GIT_COMMON_DIR"];
  }
  // Enable Node 26 bytecode compile cache across child invocations for faster repeated runs.
  env["NODE_COMPILE_CACHE"] ??= path.join(homedir(), ".cache/node-compile-cache");
  // Cap local concurrency at half the machine so parallel agent worktrees never peg CPU or RAM.
  if (env["CI"] === undefined) {
    const workers = String(localWorkerLimit(cpus));
    // Each task starts workers of its own, so half the cores here would be half of them times half of them.
    env["TURBO_CONCURRENCY"] ??= String(localGoPackages(cpus));
    env["GOMAXPROCS"] ??= workers;
    env["RAYON_NUM_THREADS"] ??= workers;
  }
  // Align Turborepo `--affected` base ref with verify's baseRef when running diff-aware.
  if (options !== undefined && !options.full && env["TURBO_SCM_BASE"] === undefined) {
    env["TURBO_SCM_BASE"] = options.baseRef;
  }
  return env;
}

const STEP_ENV = buildStepEnv();

function gitLines(
  gitArgs: readonly string[],
  cwd: string = process.cwd(),
): { readonly ok: boolean; readonly lines: string[] } {
  const res = spawnSync("git", ["-c", "core.quotePath=false", ...gitArgs], {
    encoding: "utf8",
    cwd,
    env: STEP_ENV,
    maxBuffer: 256 * 1024 * 1024, // A large repository's file names pass the default of 1 MB.
  });
  if (res.status !== 0) {
    return { ok: false, lines: [] };
  }
  return {
    ok: true,
    lines: res.stdout
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0),
  };
}

/** Every tracked file that matches. No answer is an error, since it would read as "nothing to check". */
function trackedFiles(...globs: readonly string[]): readonly string[] {
  const { ok, lines } = gitLines(["ls-files", ...globs]);
  if (!ok) throw new Error("verify: git ls-files failed. Is this a Git repository?");
  return lines;
}

function hasYaml(dir: string): boolean {
  return (
    existsSync(dir) && readdirSync(dir, { recursive: true, encoding: "utf8" }).some((file) => /\.ya?ml$/.test(file))
  );
}

type ChangedFilesResult = {
  readonly fallbackFull: boolean;
  readonly files: readonly string[];
};

export function detectChangedFiles(baseRef: string, cwd: string = process.cwd()): ChangedFilesResult {
  const mergeBaseRes = gitLines(["merge-base", baseRef, "HEAD"], cwd);
  const mergeBase = mergeBaseRes.lines[0];
  if (!mergeBaseRes.ok || mergeBase === undefined) {
    return { fallbackFull: true, files: [] };
  }
  // `--no-renames` reports both old and new paths; include `D` so deletions still trigger checks.
  const trackedRes = gitLines(["diff", "--name-only", "--no-renames", "--diff-filter=ACMRD", mergeBase], cwd);
  const untrackedRes = gitLines(["ls-files", "--others", "--exclude-standard"], cwd);
  if (!trackedRes.ok || !untrackedRes.ok) {
    return { fallbackFull: true, files: [] };
  }
  return {
    fallbackFull: false,
    files: [...new Set([...trackedRes.lines, ...untrackedRes.lines])],
  };
}

function commandExists(name: string): boolean {
  const res = spawnSync("sh", ["-c", `command -v "$1" >/dev/null 2>&1`, "_", name], {
    env: STEP_ENV,
  });
  return res.status === 0;
}

function hasPackageScript(scriptName: string): boolean {
  if (!existsSync("package.json")) {
    return false;
  }
  try {
    const pkg: unknown = JSON.parse(readFileSync("package.json", "utf8"));
    if (typeof pkg !== "object" || pkg === null || !("scripts" in pkg)) return false;
    return typeof pkg.scripts === "object" && pkg.scripts !== null && scriptName in pkg.scripts;
  } catch {
    return false;
  }
}

export function versionWarning(tool: string, installed: string, workflow: string): string | undefined {
  const escaped = tool.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pinned =
    new RegExp(`^\\s*- name: Install ${escaped} (\\S+)$`, "m").exec(workflow)?.[1] ??
    new RegExp(`^${escaped}\\t([^\\t\\n]+)`, "m").exec(workflow)?.[1];
  if (pinned === undefined) {
    return undefined;
  }
  // A release tag is `v1.2.3`, and most tools print `1.2.3`.
  const release = (version: string): string => version.replace(/^v/, "");
  if (installed.trim().split(/\s+/).map(release).includes(release(pinned))) {
    return undefined;
  }
  return `verify: warning: ${tool} (${installed.trim()}) does not match CI pin ${pinned}; align versions so a local pass matches CI.`;
}

/** Files whose comments can turn an Oxlint rule off. It reads those in an Astro file's scripts too. */
const DISABLE_SCAN_RE = /\.(?:[cm]?[jt]sx?|astro)$/;
/** What can change the answer of a package's typecheck, lint and test scripts. */
const SCRIPT_INPUT_RE = /\.(?:[cm]?[jt]sx?|json)$|^pnpm-lock\.yaml$/;

export const LOCKED_DISABLE_RULES: readonly string[] = [
  "coding-kit/disable-needs-reason",
  "coding-kit/no-tls-verify-off",
  "coding-kit/no-shell-exec",
  "coding-kit/no-raw-sql-sinks",
  "coding-kit/no-invisible-characters",
  "coding-kit/drizzle-write-needs-where",
  "coding-kit/drizzle-no-outer-db-in-tx",
  "coding-kit/drizzle-sql-traps",
  "coding-kit/require-select-columns",
  "coding-kit/bounded-decompress",
  "coding-kit/safe-redirect",
  "coding-kit/no-weak-crypto",
  "coding-kit/require-secure-cookie-flags",
  "coding-kit/no-confusable-identifiers",
  "coding-kit/no-sensitive-output",
  "coding-kit/no-append-only-writes",
  "coding-kit/no-redacted-value",
  "coding-kit/no-json-parse-cast",
  "coding-kit/no-dynamic-regexp",
];

const DISABLE_DIRECTIVE_RE = /^(?:oxlint|eslint)-disable(?:-next-line|-line)?(?:\s([\s\S]*))?$/;
// Oxlint ends the rule list at the first `--` (even glued to a rule name) or spaced single `-`.
const REASON_SEPARATOR_RE = /--|(?:^|\s)-(?:\s|$)/;

type ExtractedComment = {
  readonly line: number;
  readonly text: string;
};

const REGEX_PRECEDING_KEYWORDS = new Set([
  "return",
  "case",
  "throw",
  "typeof",
  "void",
  "delete",
  "in",
  "instanceof",
  "new",
  "yield",
  "await",
  "of",
  "else",
  "do",
]);

const SPACE_RE = /\s+/y;
const COMMENT_RE = /\/\/([^\n]*)|\/\*([\s\S]*?)(?:\*\/|$)/y;
// A string and a regex end at a line break, so an apostrophe in JSX text can't swallow the lines after it.
const STRING_RE = /'(?:\\[\s\S]|[^\\\n'])*'?|"(?:\\[\s\S]|[^\\\n"])*"?/y;
const REGEX_RE = /\/(?:\\[\s\S]|\[(?:\\[\s\S]|[^\\\n\]])*\]?|[^\\\n/[])*(?:\/[a-z]*)?/iy;
const WORD_RE = /[a-z_$][\w$]*/iy;
const NUMBER_RE = /\d[\w.]*/y;
/** The text of a template up to its end or to the next `${`. */
const TEMPLATE_RE = /(?:\\[\s\S]|\$(?!\{)|[^\\$`])*(`|\$\{)?/y;

/** The code between the two `---` lines that an Astro file starts with. */
const FRONTMATTER_RE = /^(\s*---[^\S\n]*)(\n(?:[\s\S]*?\n)??)[^\S\n]*---[^\S\n]*(?:\n|$)/;

/** Where the tag ends that `at` is in, or -1. A `>` in quotes or braces doesn't end it. */
function endOfTag(content: string, at: number): number {
  let quote = "";
  let depth = 0;
  for (let i = at; i < content.length; i += 1) {
    const char = content[i] ?? "";
    if (quote !== "") {
      if (char === quote) quote = "";
    } else if (char === "{") {
      depth += 1;
    } else if (char === "}" && depth > 0) {
      depth -= 1;
    } else if (depth === 0) {
      if (char === ">") return i;
      if (char === '"' || char === "'") quote = char;
    }
  }
  return -1;
}

/**
 * Where the code of an Astro file starts and ends: its frontmatter and its scripts, the parts that Oxlint lints. The
 * text around them is no code, and an `image/*` in it would open a comment that hides the scripts below:
 * https://github.com/oxc-project/oxc/blob/oxlint_v1.99.0/crates/oxc_linter/src/loader/partial_loader/astro.rs
 */
function astroCode(content: string): readonly (readonly [start: number, end: number])[] {
  const parts: [number, number][] = [];
  let at = 0;
  const [frontmatter = "", fence = "", code = ""] = FRONTMATTER_RE.exec(content) ?? [];
  if (frontmatter !== "") {
    parts.push([fence.length, fence.length + code.length]);
    at = frontmatter.length;
  }
  for (;;) {
    const script = content.indexOf("<script", at);
    if (script === -1) return parts;
    const comment = content.indexOf("<!--", at);
    if (comment !== -1 && comment < script) {
      const end = content.indexOf("-->", comment + 4);
      if (end === -1) return parts;
      at = end + 3;
      continue;
    }
    const tagEnd = endOfTag(content, script + 7);
    if (tagEnd === -1) return parts;
    at = tagEnd + 1;
    if (content[tagEnd - 1] === "/") continue;
    const end = content.indexOf("</script>", at);
    if (end === -1) return parts;
    parts.push([at, end]);
    at = end + 9;
  }
}

/**
 * The comments of JS or TS code. Strings, regexes and templates are read as such, with the code inside a
 * template's `${...}`, so none of them can pass for a comment or hide one.
 */
function extractComments(content: string, firstLine = 1): readonly ExtractedComment[] {
  const comments: ExtractedComment[] = [];
  /** The open braces inside each `${...}` that we are in. */
  const depths: number[] = [];
  let at = 0;
  let line = firstLine;
  let canStartRegex = true;
  let previous = "";

  const take = (token: RegExp): RegExpExecArray | null => {
    token.lastIndex = at;
    const match = token.exec(content);
    if (match !== null) {
      at += match[0].length;
      line += match[0].split("\n").length - 1;
    }
    return match;
  };

  while (at < content.length) {
    if (take(SPACE_RE) !== null) continue;
    const startLine = line;
    const comment = take(COMMENT_RE);
    if (comment !== null) {
      comments.push({ line: startLine, text: (comment[1] ?? comment[2] ?? "").trim() });
      continue;
    }

    const char = content[at] ?? "";
    const depth = depths.at(-1);
    const word = take(WORD_RE)?.[0];
    if (word !== undefined) {
      canStartRegex = REGEX_PRECEDING_KEYWORDS.has(word);
    } else if (char === "`" || (char === "}" && depth === 0)) {
      if (char === "}") depths.pop();
      at += 1;
      canStartRegex = take(TEMPLATE_RE)?.[1] === "${";
      if (canStartRegex) depths.push(0);
    } else if (take(STRING_RE) !== null || take(NUMBER_RE) !== null) {
      canStartRegex = false;
    } else if (canStartRegex && previous !== "<" && take(REGEX_RE) !== null) {
      canStartRegex = false;
    } else {
      if (depth !== undefined && char === "{") depths[depths.length - 1] = depth + 1;
      if (depth !== undefined && char === "}") depths[depths.length - 1] = depth - 1;
      canStartRegex = char === "}" ? depth !== undefined : char !== ")" && char !== "]";
      at += 1;
    }
    previous = char;
  }
  return comments;
}

/**
 * Scan source comments outside Oxlint's directive filter so blanket disables, self-suppression of
 * `coding-kit/disable-needs-reason`, and inline disables of locked security rules can never hide.
 */
export function findDisallowedDisables(filePath: string, content: string): readonly string[] {
  const findings: string[] = [];
  const comments = filePath.endsWith(".astro")
    ? astroCode(content).flatMap(([start, end]) =>
        extractComments(content.slice(start, end), content.slice(0, start).split("\n").length),
      )
    : extractComments(content);
  for (const comment of comments) {
    // Oxlint uses Rust's `char::is_whitespace`, which includes U+0085 (NEL) unlike JS `\s`.
    const text = comment.text.replaceAll("\u0085", " ").trim();
    const match = DISABLE_DIRECTIVE_RE.exec(text);
    if (match === null) continue;
    const rest = (match[1] ?? "").trim();
    const separator = REASON_SEPARATOR_RE.exec(rest);
    const rulePart = (separator === null ? rest : rest.slice(0, separator.index)).trim();
    const names = rulePart.split(/[\s,]+/).filter((part) => part.length > 0);
    if (names.length === 0) {
      findings.push(`${filePath}:${String(comment.line)}: blanket lint disable without explicit rule names`);
    } else {
      for (const locked of LOCKED_DISABLE_RULES) {
        if (names.includes(locked)) {
          findings.push(`${filePath}:${String(comment.line)}: inline disable of locked rule ${locked}`);
        }
      }
    }
  }
  return findings;
}

function warnOnToolVersionDrift(quiet: boolean): void {
  if (quiet) return;
  const sources: string[] = [];
  if (existsSync("tools/tools.tsv")) {
    sources.push(readFileSync("tools/tools.tsv", "utf8"));
  }
  const workflowFiles = gitLines(["ls-files", ".github/workflows/*.yml", ".github/workflows/*.yaml"]).lines;
  for (const wf of workflowFiles) {
    if (existsSync(wf)) {
      sources.push(readFileSync(wf, "utf8"));
    }
  }
  if (sources.length === 0) return;
  const combined = sources.join("\n");

  for (const [tool, args] of [
    ["actionlint", ["-version"]],
    ["zizmor", ["--version"]],
    ["betterleaks", ["version"]],
  ] as const) {
    if (!commandExists(tool)) continue;
    const res = spawnSync(tool, [...args], { env: STEP_ENV, encoding: "utf8", stdio: "pipe" });
    if (res.status !== 0) continue;
    const installed = `${res.stdout} ${res.stderr}`.trim();
    const warning = versionWarning(tool, installed, combined);
    if (warning !== undefined) {
      console.warn(warning);
    }
  }
}

export function selectStepsByPart<T extends { readonly name: string }>(
  steps: readonly T[],
  part: string | undefined,
): { readonly matched: readonly T[]; readonly error?: string } {
  if (part === undefined) {
    return { matched: steps };
  }
  const requested = part
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (requested.length === 0) {
    const available = steps.map((step) => step.name).join(", ") || "(none)";
    return {
      matched: [],
      error: `verify: --part "${part}" is empty (available: ${available})`,
    };
  }
  const availableLower = new Set(steps.map((step) => step.name.toLowerCase()));
  const unknown = requested.filter((item) => !availableLower.has(item.toLowerCase()));
  if (unknown.length > 0) {
    const available = steps.map((step) => step.name).join(", ") || "(none)";
    return {
      matched: [],
      error: `verify: --part "${part}" contains unknown step(s): ${unknown.join(", ")} (available: ${available})`,
    };
  }
  const wanted = new Set(requested.map((item) => item.toLowerCase()));
  const matched = steps.filter((step) => wanted.has(step.name.toLowerCase()));
  return { matched };
}

/** The end of what a step prints, from the start of a line. All of it can be more than the memory holds. */
export class OutputTail {
  #chunks: Buffer[] = [];
  #size = 0;
  #omitted = 0;
  readonly #maxBytes: number;

  constructor(maxBytes: number = MAX_OUTPUT_BYTES) {
    this.#maxBytes = maxBytes;
  }

  push(chunk: Buffer): void {
    this.#chunks.push(chunk);
    this.#size += chunk.length;
    // Cut only at twice the limit, so that a stream of small chunks isn't copied again for each one.
    if (this.#size <= 2 * this.#maxBytes) return;
    const all = Buffer.concat(this.#chunks);
    const cut = all.length - this.#maxBytes;
    const nextLine = all.indexOf("\n", cut) + 1;
    // A line longer than the limit is cut inside.
    const start = nextLine === 0 || nextLine === all.length ? cut : nextLine;
    this.#omitted += all.toString("latin1", 0, start).split("\n").length - 1;
    // A copy, because a view keeps all of it in memory.
    this.#chunks = [Buffer.from(all.subarray(start))];
    this.#size = all.length - start;
  }

  get text(): string {
    return Buffer.concat(this.#chunks).toString();
  }

  get size(): number {
    return this.#size;
  }

  /** How many lines came before the text. */
  get omitted(): number {
    return this.#omitted;
  }
}

function withOmitted(text: string, lines: number): string {
  return lines === 0 ? text : `... (${String(lines)} earlier lines omitted)\n${text}`;
}

/** `show`: print the text also with --quiet. */
type StepResult = { readonly code: number; readonly show: boolean; readonly text: string };

/** A closed terminal sends SIGHUP to its own processes only, and a step in its own group is none of them. */
const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
/** How long a step may take to end by itself once it is told to. */
const STOP_GRACE_MS = 3000;
/** Windows has no process groups, and gives a detached child a window. */
const HAS_GROUPS = process.platform !== "win32";

/** Reaches the step's tool, and what that started in its group. Says whether one was still there; signal 0 only asks. */
function signalStep(child: ChildProcess, signal: NodeJS.Signals | 0): boolean {
  if (child.pid === undefined) return false;
  try {
    return HAS_GROUPS ? process.kill(-child.pid, signal) : child.kill(signal);
  } catch {
    return false;
  }
}

/** Ends the steps, and then this process: its end releases the suite lock, so not before they are gone. */
async function stopAndExit(running: ReadonlySet<ChildProcess>, signal: NodeJS.Signals): Promise<void> {
  // A step leaves `running` when its tool ends, and what the tool started can still be there then.
  const told = [...running].filter((child) => signalStep(child, "SIGTERM"));
  const deadline = performance.now() + STOP_GRACE_MS;
  while (told.some((child) => signalStep(child, 0)) && performance.now() < deadline) await sleep(20);
  for (const child of told) signalStep(child, "SIGKILL");
  process.exit(128 + constants.signals[signal]);
}

async function runStep(step: Step, env: NodeJS.ProcessEnv, running: Set<ChildProcess>): Promise<StepResult> {
  const missing = [step.program, step.needs ?? step.program].find((tool) => !commandExists(tool));
  if (missing !== undefined) {
    return step.optional === true
      ? {
          code: 0,
          show: true,
          text: `skip  ${step.name}: nothing checked this, since ${missing} isn't installed`,
        }
      : {
          code: 1,
          show: true,
          text: `FAIL  ${step.name}\n  missing required tool: ${missing}`,
        };
  }

  const started = Date.now();
  const out = new OutputTail();
  const err = new OutputTail();
  const status = await new Promise<number | null>((resolve) => {
    const child = spawn(step.program, step.args, {
      cwd: step.cwd,
      env,
      stdio: ["ignore", "pipe", "pipe"],
      detached: HAS_GROUPS,
    });
    running.add(child);
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    child.on("error", (error) => err.push(Buffer.from(String(error))));
    child.on("close", (code) => {
      running.delete(child);
      resolve(code);
    });
  });
  const title = `${step.name} (${String(Date.now() - started)}ms)`;
  const indent = (text: string): string => text.replaceAll(/^/gm, "  ");

  if (status !== 0) {
    const lines = [out, err]
      .map(({ text }) => text.trimEnd())
      .filter(Boolean)
      .join("\n")
      .split("\n");
    const shown = lines.slice(-MAX_FAILURE_LINES);
    const omitted = out.omitted + err.omitted + lines.length - shown.length;
    return { code: status ?? 1, show: true, text: `FAIL  ${title}\n${indent(withOmitted(shown.join("\n"), omitted))}` };
  }
  const said = step.speaks === true ? withOmitted(out.text.trimEnd(), out.omitted) : "";
  return {
    code: 0,
    show: said !== "",
    text: `ok    ${title}${said === "" ? "" : `\n${indent(said)}`}`,
  };
}

type RunOptions = {
  readonly quiet: boolean;
  readonly env: NodeJS.ProcessEnv;
  readonly limit?: number;
  readonly onFailure?: (name: string, code: number) => void;
};

/**
 * Runs the steps side by side, `limit` at a time, and prints each result in the order given. A step
 * with `after` waits for that step. Returns how many failed. A signal that ends this process first stops
 * every step that runs, with all that its tool started.
 */
export async function runSteps(
  steps: readonly Step[],
  {
    quiet,
    env,
    onFailure,
    limit = env["CI"] === undefined ? localGoPackages() : Math.max(2, Math.floor(availableParallelism() / 3)),
  }: RunOptions,
): Promise<number> {
  const running = new Set<ChildProcess>();
  let stopping = false;
  const stop = (signal: NodeJS.Signals): void => {
    // Ctrl-C arrives twice when a package manager passes it on.
    if (stopping) return;
    stopping = true;
    void stopAndExit(running, signal);
  };

  const results = steps.map(() => Promise.withResolvers<StepResult>());
  const queue = steps.entries();
  const work = async (): Promise<void> => {
    for (const [index, step] of queue) {
      await results[steps.findIndex(({ name }) => name === step.after)]?.promise;
      const result = await runStep(step, env, running);
      // The signal ended this step, and the process is next: start no other, and call this one no failure.
      if (stopping) return;
      results[index]?.resolve(result);
    }
  };

  for (const signal of STOP_SIGNALS) process.on(signal, stop);
  try {
    void Promise.all(Array.from({ length: limit }, work));

    let failed = 0;
    for (const [index, { promise }] of results.entries()) {
      const { code, show, text } = await promise;
      if (code !== 0) {
        onFailure?.(steps[index]!.name, code);
        failed += 1;
        console.error(text);
      } else if (show || !quiet) {
        console.log(text);
      }
    }
    return failed;
  } finally {
    for (const signal of STOP_SIGNALS) process.off(signal, stop);
  }
}

/** Runs the steps while no other suite on this machine does. When the lock never comes free, none ran, so all failed. */
export async function runSuiteSteps(
  lock: SuiteLockOptions,
  steps: readonly Step[],
  options: RunOptions,
): Promise<number> {
  try {
    return await withSuiteLock(lock, async ({ env }) =>
      runSteps(steps, { ...options, env: { ...options.env, ...env } }),
    );
  } catch (error) {
    if (!(error instanceof SuiteLockTimeout)) throw error;
    console.error(`FAIL  ${steps.map(({ name }) => name).join(", ")}\n  ${error.message}`);
    for (const step of steps) options.onFailure?.(step.name, 1);
    return steps.length;
  }
}

/** Print one summary after both phases, in plan order even when steps finished out of order. */
export async function runChecks(
  steps: readonly Step[],
  options: RunOptions,
  disableViolations: readonly string[],
): Promise<number> {
  const failures: { name: string; code: number }[] = [];
  const onFailure = (name: string, code: number): void => {
    failures.push({ name, code });
  };
  if (disableViolations.length > 0) {
    console.error("FAIL  locked disable directives");
    for (const violation of disableViolations) console.error(`  ${violation}`);
    onFailure("locked disable directives", 1);
  }
  const locked = (step: Step): boolean => step.heavy === true || step.suite === true;
  const suite = steps.filter(locked);
  await runSteps(
    steps.filter((step) => !locked(step)),
    { quiet: options.quiet, env: options.env, onFailure },
  );
  if (suite.length > 0) await runSuiteSteps(SUITE_LOCK, suite, { ...options, onFailure });
  if (failures.length === 0) return 0;
  const total = steps.length + Number(disableViolations.length > 0);
  console.error(`\nverify: ${failures.length} of ${total} checks failed`);
  for (const { name, code } of failures) console.error(`  ${name} (exit ${code})`);
  return failures[0]!.code;
}

/**
 * `buf format` (fails on a file `buf format -w` would change), `buf lint`, and `buf breaking` against
 * the merge base: a removed, renumbered or renamed field breaks every client already deployed. A base
 * without `buf.yaml` has nothing to break (buf would read no `.proto` file there and fail). An unknown
 * base is passed on, so buf fails loudly on it.
 */
export function bufSteps(baseRef: string, cwd: string = process.cwd()): Step[] {
  const steps: Step[] = [
    { name: "buf format", program: "buf", args: ["format", "--diff", "--exit-code"], cwd },
    { name: "buf lint", program: "buf", args: ["lint"], cwd },
  ];
  const base = gitLines(["merge-base", baseRef, "HEAD"], cwd).lines[0];
  if (base !== undefined && !gitLines(["cat-file", "-e", `${base}:buf.yaml`], cwd).ok) {
    return steps;
  }
  steps.push({
    name: "buf breaking",
    program: "buf",
    args: ["breaking", "--against", `.git#ref=${base ?? baseRef}`],
    cwd,
  });
  return steps;
}

/** Both tools fail when they find nothing to read. */
function workflowSteps(matches: (re: RegExp) => boolean): readonly Step[] {
  const steps: Step[] = [];
  if (hasYaml(".github/workflows") && matches(/^\.github\/workflows\//)) {
    steps.push({
      name: "actionlint",
      program: "actionlint",
      args: [],
    });
  }
  const hasDependabot = existsSync(".github/dependabot.yml") || existsSync(".github/dependabot.yaml");
  if ((hasYaml(".github/workflows") || hasYaml(".github/actions") || hasDependabot) && matches(/^\.github\//)) {
    const args = [
      "--offline",
      "--persona=auditor",
      ...(existsSync("zizmor.yml") ? ["--config", "zizmor.yml"] : []),
      "--strict-collection",
      "--no-ignores",
    ];
    // The most cautious persona also reports what the kit calls clean. The kit's script keeps of each audit what the kit
    // decided, and without the script the severity has to do. The script fails when zizmor does, and so prints no JSON.
    const filter = "scripts/check-workflows.ts";
    const filtered = `zizmor "$@" --no-exit-codes --format=json .github | node ${filter} --zizmor`;
    steps.push(
      existsSync(filter)
        ? { name: "zizmor", program: "sh", needs: "zizmor", args: ["-c", filtered, "sh", ...args] }
        : { name: "zizmor", program: "zizmor", args: [...args, "--min-severity=medium", ".github"] },
    );
  }
  return steps;
}

/** The checks of the other kits that the project copied, each with the words of `CHECK_<NAME>_ARGS` as its arguments. */
function kitChecks(optional: boolean): Step[] {
  const checks: readonly Step[] = [
    { name: "migrations", program: "sh", needs: "squawk", optional, args: ["scripts/check-migrations.sh"] },
    { name: "workflows", program: "node", args: ["scripts/check-workflows.ts"] },
    { name: "docker", program: "node", args: ["scripts/check-docker.ts"] },
    {
      name: "terraform",
      program: "node",
      args: ["scripts/check-terraform.ts", `--engine=${process.env["TF_ENGINE"] ?? "terraform"}`],
    },
    { name: "deps", program: "node", args: ["scripts/check-deps.ts"] },
  ];
  return checks
    .filter(({ args: [file = ""] }) => existsSync(file))
    .map((step) => {
      const more = process.env[`CHECK_${step.name.toUpperCase()}_ARGS`] ?? "";
      return { ...step, args: [...step.args, ...more.split(/\s+/).filter(Boolean)] };
    });
}

function buildSteps(options: VerifyOptions, files: readonly string[], runFull: boolean): readonly Step[] {
  const matches = (re: RegExp): boolean => runFull || files.some((file) => re.test(file));
  /** The files a tool reads: every tracked one of `globs` in a full run, and the changed ones that match `re` otherwise. */
  const select = (re: RegExp, ...globs: readonly string[]): readonly string[] =>
    (runFull ? trackedFiles(...globs) : files.filter((file) => re.test(file))).filter((file) => existsSync(file));

  const steps: Step[] = [];
  // A laptop may lack one of these tools. CI and a full run may not: they decide what merges.
  const optional = !options.full && process.env["CI"] === undefined;

  // Secrets in the branch's commits (HEAD's whole history with --full), also in what only a merge commit adds, which
  // betterleaks leaves out by itself. A revision or an object that git can't read fails the scan. Allow comments are off, so a
  // finding is waved only through .betterleaks.toml or a hashed .betterleaksignore entry.
  steps.push({
    name: "betterleaks",
    program: "betterleaks",
    optional,
    args: [
      "git",
      "--no-banner",
      "--no-color",
      "--redact",
      "--no-allow-signatures",
      "--include=merges",
      ...(existsSync(".betterleaks.toml") ? ["--config", ".betterleaks.toml"] : []),
      ...(existsSync(".betterleaksignore") ? ["--ignore-file", ".betterleaksignore"] : []),
      `--revision=${runFull ? "HEAD" : `${options.baseRef}..HEAD`}`,
    ],
  });

  if (existsSync("scripts/check-unicode.ts")) {
    steps.push({
      name: "unicode safety",
      program: "node",
      args: ["scripts/check-unicode.ts"],
    });
  }

  if (existsSync("scripts/check-diff-integrity.ts")) {
    steps.push({
      name: "diff integrity",
      program: "node",
      args: ["scripts/check-diff-integrity.ts", options.baseRef],
      speaks: true,
    });
  }

  steps.push(...kitChecks(optional));

  const mdFiles = select(/\.md$/, "*.md");
  if (mdFiles.length > 0) {
    steps.push({
      name: "lychee",
      program: "lychee",
      optional,
      args: ["--offline", "--no-progress", "--include-fragments", ...mdFiles],
    });
  }

  const proseFiles = select(/\.(?:md|mdx|txt)$/, "*.md", "*.mdx", "*.txt");
  if (proseFiles.length > 0) {
    steps.push({
      name: "typos",
      program: "typos",
      optional,
      args: ["--format", "brief", "--force-exclude", ...proseFiles],
    });
  }

  const shFiles = select(/(?:^\.githooks\/|\.(?:sh|bash)$)/, "*.sh", "*.bash", ".githooks/*");
  if (shFiles.length > 0) {
    steps.push(
      {
        name: "shellcheck",
        program: "shellcheck",
        args: ["--norc", "--color=never", ...shFiles],
      },
      {
        name: "shfmt",
        program: "shfmt",
        args: ["-d", ...shFiles],
      },
    );
  }

  steps.push(...workflowSteps(matches));

  // The coding-kit package's Opengrep taint rules (SSRF, path traversal). A full run follows request
  // input across files; a diff-aware run reads each changed file on its own, and --force-exclude
  // keeps named files under the same ignores (test folders, .semgrepignore) as a full run.
  const opengrepRules = "node_modules/coding-kit/opengrep";
  const scripts = select(/\.[cm]?[jt]sx?$/, "*.[jt]s", "*.[jt]sx", "*.[cm][jt]s");
  if (existsSync(opengrepRules) && scripts.length > 0) {
    const targets = runFull ? ["--enable-interfile", "."] : ["--force-exclude", ...scripts];
    steps.push({
      name: "opengrep",
      program: "opengrep",
      optional,
      suite: true,
      args: ["scan", "--config", opengrepRules, "--no-rewrite-rule-ids", "--error", "--quiet", ...targets],
    });
  }

  if (existsSync("buf.yaml") && matches(/(?:\.proto|(?:^|\/)buf\.(?:yaml|lock))$/)) {
    steps.push(...bufSteps(options.baseRef));
  }

  if (existsSync("turbo.json") && matches(SCRIPT_INPUT_RE)) {
    const turboArgs = runFull
      ? ["exec", "turbo", "run", "typecheck", "lint", "test"]
      : ["exec", "turbo", "run", "typecheck", "lint", "test", "--affected"];
    steps.push({
      name: runFull ? "turbo (full)" : "turbo (affected)",
      program: "pnpm",
      args: turboArgs,
      heavy: options.full,
      suite: true,
    });
  } else if (existsSync("package.json") && matches(SCRIPT_INPUT_RE)) {
    for (const script of ["typecheck", "lint", "test"] as const) {
      if (hasPackageScript(script)) {
        steps.push({
          name: `pnpm ${script}`,
          program: "pnpm",
          args: ["run", script],
          heavy: script === "test" && options.full,
          suite: true,
        });
      }
    }
  }

  const hasKnipConfig = [
    "knip.json",
    "knip.jsonc",
    ".knip.json",
    ".knip.jsonc",
    "knip.ts",
    "knip.config.ts",
    "knip.config.js",
  ].some((name) => existsSync(name));
  if (hasKnipConfig && matches(/\.(?:[cm]?[jt]sx?|json)$/)) {
    steps.push(
      {
        name: "knip",
        program: "pnpm",
        args: ["exec", "knip"],
      },
      {
        name: "knip (production)",
        program: "pnpm",
        args: ["exec", "knip", "--production"],
      },
    );
  }

  const isLocked = (step: Step): boolean => step.heavy === true || step.suite === true;
  // pnpm steps share node_modules and build output, so each waits for the one before it within its phase.
  const chainPnpm = (phase: readonly Step[]): Step[] => {
    const pnpm = phase.filter(({ program }) => program === "pnpm");
    return phase.map((step) => {
      const before = pnpm[pnpm.indexOf(step) - 1];
      return before === undefined ? step : { ...step, after: before.name };
    });
  };
  return [...chainPnpm(steps.filter((step) => !isLocked(step))), ...chainPnpm(steps.filter(isLocked))];
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  warnOnToolVersionDrift(options.quiet);
  const detected = options.full
    ? { fallbackFull: true, files: [] as readonly string[] }
    : detectChangedFiles(options.baseRef);
  const runFull = detected.fallbackFull || (process.env["CI"] !== undefined && detected.files.length === 0);
  const scripts = (
    runFull
      ? [
          ...new Set([
            ...trackedFiles("*.ts", "*.tsx", "*.js", "*.jsx", "*.mts", "*.mjs", "*.cts", "*.cjs", "*.astro"),
            ...trackedFiles("--others", "--exclude-standard").filter((file) => DISABLE_SCAN_RE.test(file)),
          ]),
        ]
      : detected.files.filter((file) => DISABLE_SCAN_RE.test(file))
  ).filter((file) => existsSync(file));
  const disableViolations = scripts.flatMap((file) => findDisallowedDisables(file, readFileSync(file, "utf8")));
  const stepEnv = buildStepEnv(process.env, options);
  const allSteps = buildSteps(options, detected.files, runFull).filter(
    (step) => !(options.fast && step.heavy === true),
  );
  const selection = selectStepsByPart(allSteps, options.part);
  if (selection.error !== undefined) {
    for (const violation of disableViolations) console.error(violation);
    console.error(selection.error);
    process.exit(2);
  }
  process.exitCode = await runChecks(
    selection.matched,
    { quiet: options.quiet, env: stepEnv, limit: 1 },
    disableViolations,
  );
}

if (import.meta.main) {
  await main();
}
