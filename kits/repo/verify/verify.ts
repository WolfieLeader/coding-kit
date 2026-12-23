import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { withSuiteLock } from "./suite-lock.ts";

export type Step = {
  readonly name: string;
  readonly program: string;
  readonly args: readonly string[];
  readonly cwd?: string;
  readonly heavy?: boolean;
  /** Prints what a passing step says, also with --quiet. */
  readonly speaks?: boolean;
  /** Without its program the step is skipped, and says so. Otherwise it fails. */
  readonly optional?: boolean;
  /** The name of an earlier step that must end first. */
  readonly after?: string;
};

export type VerifyOptions = {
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

export function buildStepEnv(
  baseEnv: NodeJS.ProcessEnv = process.env,
  options?: Pick<VerifyOptions, "full" | "baseRef">,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...baseEnv };
  const res = spawnSync("git", ["rev-parse", "--local-env-vars"], { encoding: "utf8", env });
  if (res.status === 0) {
    for (const key of res.stdout.split("\n").map((s) => s.trim()).filter(Boolean)) {
      delete env[key];
    }
  } else {
    delete env["GIT_DIR"];
    delete env["GIT_WORK_TREE"];
    delete env["GIT_INDEX_FILE"];
    delete env["GIT_COMMON_DIR"];
  }
  // Enable Node 26 bytecode compile cache across child invocations for faster repeated runs.
  env["NODE_COMPILE_CACHE"] ??= path.join(tmpdir(), "node-compile-cache");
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
  const res = spawnSync("git", gitArgs, { encoding: "utf8", cwd, env: STEP_ENV });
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

export type ChangedFilesResult = {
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
  const res = spawnSync("sh", ["-c", `command -v "$1" >/dev/null 2>&1`, "_", name], { env: STEP_ENV });
  return res.status === 0;
}

function hasPackageScript(scriptName: string): boolean {
  if (!existsSync("package.json")) {
    return false;
  }
  try {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
      readonly scripts?: Readonly<Record<string, string>>;
    };
    return typeof pkg.scripts?.[scriptName] === "string";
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
  const tokens = installed.trim().split(/\s+/);
  if (tokens.includes(pinned) || tokens.includes(`v${pinned}`)) {
    return undefined;
  }
  return `verify: warning: ${tool} (${installed.trim()}) does not match CI pin ${pinned}; align versions so a local pass matches CI.`;
}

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

const DISABLE_DIRECTIVE_RE = /^(?:oxlint|eslint)-disable(?:-next-line|-line)?(?:\s+([\s\S]*))?$/;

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

/**
 * Extract JS/TS comments while skipping string literals, regex literals, and template literals
 * (including nested `${...}` template expressions) so test fixtures, regexes like `/\`/`, or
 * error messages cannot desynchronize scanning or hide locked disable directives.
 */
function extractComments(content: string): readonly ExtractedComment[] {
  const comments: ExtractedComment[] = [];
  let line = 1;
  let i = 0;
  let canStartRegex = true;
  let prevNonWs = "";
  // Stack of open brace depths for active `${ ... }` template interpolations.
  const templateBraceDepths: number[] = [];

  const scanTemplateChunk = (): void => {
    while (i < content.length) {
      const cur = content[i];
      if (cur === "\\") {
        if (content[i + 1] === "\n") line += 1;
        i += 2;
        continue;
      }
      if (cur === "\n") {
        line += 1;
        i += 1;
        continue;
      }
      if (cur === "`") {
        i += 1;
        canStartRegex = false;
        prevNonWs = "`";
        return;
      }
      if (cur === "$" && content[i + 1] === "{") {
        templateBraceDepths.push(0);
        canStartRegex = true;
        prevNonWs = "{";
        i += 2;
        return;
      }
      i += 1;
    }
  };

  while (i < content.length) {
    const ch = content[i];
    const next = content[i + 1];

    if (ch === "\n") {
      line += 1;
      i += 1;
      continue;
    }

    if (ch === " " || ch === "\t" || ch === "\r") {
      i += 1;
      continue;
    }

    if (templateBraceDepths.length > 0) {
      if (ch === "{") {
        const top = templateBraceDepths[templateBraceDepths.length - 1] ?? 0;
        templateBraceDepths[templateBraceDepths.length - 1] = top + 1;
        canStartRegex = true;
        i += 1;
        continue;
      }
      if (ch === "}") {
        const top = templateBraceDepths[templateBraceDepths.length - 1] ?? 0;
        if (top === 0) {
          templateBraceDepths.pop();
          i += 1;
          scanTemplateChunk();
          continue;
        }
        templateBraceDepths[templateBraceDepths.length - 1] = top - 1;
        canStartRegex = true;
        i += 1;
        continue;
      }
    }

    // Single- and double-quoted JS strings cannot span unescaped newlines; stopping on `\n`
    // prevents JSX apostrophes from swallowing later lines.
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i += 1;
      while (i < content.length) {
        const cur = content[i];
        if (cur === "\\") {
          if (content[i + 1] === "\n") line += 1;
          i += 2;
          continue;
        }
        if (cur === "\n") {
          break;
        }
        if (cur === quote) {
          i += 1;
          break;
        }
        i += 1;
      }
      canStartRegex = false;
      continue;
    }

    if (ch === "`") {
      i += 1;
      scanTemplateChunk();
      continue;
    }

    if (ch === "/" && next === "/") {
      const startLine = line;
      i += 2;
      const start = i;
      while (i < content.length && content[i] !== "\n") {
        i += 1;
      }
      comments.push({ line: startLine, text: content.slice(start, i).trim() });
      continue;
    }

    if (ch === "/" && next === "*") {
      const startLine = line;
      i += 2;
      const start = i;
      while (i < content.length && !(content[i] === "*" && content[i + 1] === "/")) {
        if (content[i] === "\n") line += 1;
        i += 1;
      }
      comments.push({ line: startLine, text: content.slice(start, i).trim() });
      i += 2;
      continue;
    }

    // Regex literal: `/pattern/flags` cannot span an unescaped newline; track `[...]` classes
    // so `/\`/` or `/[/"']/` never enters template or string scanning mode, and ignore JSX `</`.
    if (ch === "/" && canStartRegex && prevNonWs !== "<" && next !== "/" && next !== "*") {
      i += 1;
      let inCharClass = false;
      while (i < content.length) {
        const cur = content[i];
        if (cur === "\\") {
          i += 2;
          continue;
        }
        if (cur === "\n") {
          break;
        }
        if (cur === "[") {
          inCharClass = true;
          i += 1;
          continue;
        }
        if (cur === "]" && inCharClass) {
          inCharClass = false;
          i += 1;
          continue;
        }
        if (cur === "/" && !inCharClass) {
          i += 1;
          while (i < content.length && /[a-z]/i.test(content[i] ?? "")) {
            i += 1;
          }
          break;
        }
        i += 1;
      }
      canStartRegex = false;
      prevNonWs = "/";
      continue;
    }

    if (ch !== undefined && /[A-Za-z_$]/.test(ch)) {
      const start = i;
      i += 1;
      while (i < content.length && /[A-Za-z0-9_$]/.test(content[i] ?? "")) {
        i += 1;
      }
      const word = content.slice(start, i);
      canStartRegex = REGEX_PRECEDING_KEYWORDS.has(word);
      prevNonWs = word[word.length - 1] ?? "";
      continue;
    }

    if (ch !== undefined && /[0-9]/.test(ch)) {
      i += 1;
      while (i < content.length && /[0-9a-fA-FxXoObBn._]/.test(content[i] ?? "")) {
        i += 1;
      }
      canStartRegex = false;
      prevNonWs = "0";
      continue;
    }

    canStartRegex = ch !== ")" && ch !== "]" && ch !== "}";
    prevNonWs = ch ?? "";
    i += 1;
  }

  return comments;
}

/**
 * Scan source comments outside Oxlint's directive filter so blanket disables, self-suppression of
 * `coding-kit/disable-needs-reason`, and inline disables of locked security rules can never hide.
 */
export function findDisallowedDisables(filePath: string, content: string): readonly string[] {
  const findings: string[] = [];
  for (const comment of extractComments(content)) {
    const match = DISABLE_DIRECTIVE_RE.exec(comment.text);
    if (match === null) continue;
    const rest = (match[1] ?? "").trim();
    // Oxlint ends the rule list at the first `--`, even one glued to a rule name (`rule-- why`).
    const reasonStart = rest.indexOf("--");
    const rulePart = (reasonStart === -1 ? rest : rest.slice(0, reasonStart)).trim();
    if (rulePart.length === 0) {
      findings.push(`${filePath}:${String(comment.line)}: blanket lint disable without explicit rule names`);
    } else {
      const names = rulePart.split(/[\s,]+/).filter((part) => part.length > 0);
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
    const installed = `${res.stdout ?? ""} ${res.stderr ?? ""}`.trim();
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

/** `show`: print the text also with --quiet. */
type StepResult = { readonly ok: boolean; readonly show: boolean; readonly text: string };

async function runStep(step: Step, env: NodeJS.ProcessEnv): Promise<StepResult> {
  if (!commandExists(step.program)) {
    return step.optional === true
      ? { ok: true, show: true, text: `skip  ${step.name}: nothing checked this, since ${step.program} isn't installed` }
      : { ok: false, show: true, text: `FAIL  ${step.name}\n  missing required tool: ${step.program}` };
  }

  const started = Date.now();
  const { status, stdout, stderr } = await new Promise<{ status: number | null; stdout: string; stderr: string }>(
    (resolve) => {
      const child = spawn(step.program, step.args, { cwd: step.cwd, env, stdio: ["ignore", "pipe", "pipe"] });
      const out: Buffer[] = [];
      const err: Buffer[] = [];
      child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
      child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
      child.on("error", (error) => err.push(Buffer.from(String(error))));
      child.on("close", (code) => {
        resolve({ status: code, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(err).toString() });
      });
    },
  );
  const title = `${step.name} (${String(Date.now() - started)}ms)`;
  const indent = (text: string): string => text.replaceAll(/^/gm, "  ");

  if (status !== 0) {
    const lines = [stdout, stderr].map((text) => text.trimEnd()).filter(Boolean).join("\n").split("\n");
    const shown = lines.slice(-MAX_FAILURE_LINES);
    if (shown.length < lines.length) {
      shown.unshift(`... (${String(lines.length - shown.length)} earlier lines omitted)`);
    }
    return { ok: false, show: true, text: `FAIL  ${title}\n${indent(shown.join("\n"))}` };
  }
  const said = step.speaks === true ? stdout.trimEnd() : "";
  return { ok: true, show: said !== "", text: `ok    ${title}${said === "" ? "" : `\n${indent(said)}`}` };
}

/**
 * Runs the steps side by side, `limit` at a time, and prints each result in the order given. A step
 * with `after` waits for that step. Returns how many failed.
 */
export async function runSteps(
  steps: readonly Step[],
  { quiet, env, limit = Math.max(2, Math.floor(availableParallelism() / 3)) }: {
    readonly quiet: boolean;
    readonly env: NodeJS.ProcessEnv;
    readonly limit?: number;
  },
): Promise<number> {
  const results = steps.map(() => Promise.withResolvers<StepResult>());
  const queue = steps.entries();
  const work = async (): Promise<void> => {
    for (const [index, step] of queue) {
      await results[steps.findIndex(({ name }) => name === step.after)]?.promise;
      results[index]?.resolve(await runStep(step, env));
    }
  };
  void Promise.all(Array.from({ length: limit }, work));

  let failed = 0;
  for (const { promise } of results) {
    const { ok, show, text } = await promise;
    if (!ok) {
      failed += 1;
      console.error(text);
    } else if (show || !quiet) {
      console.log(text);
    }
  }
  return failed;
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
  steps.push({ name: "buf breaking", program: "buf", args: ["breaking", "--against", `.git#ref=${base ?? baseRef}`], cwd });
  return steps;
}

function buildSteps(options: VerifyOptions): readonly Step[] {
  const detected = options.full
    ? { fallbackFull: true, files: [] as readonly string[] }
    : detectChangedFiles(options.baseRef);
  const runFull = options.full || detected.fallbackFull;
  const files = detected.files;
  const matches = (re: RegExp): boolean => runFull || files.some((file) => re.test(file));
  const matchingFiles = (re: RegExp): string[] =>
    files.filter((file) => re.test(file) && existsSync(file));

  const steps: Step[] = [];
  // A laptop may lack one of these tools. CI and a full run may not: they decide what merges.
  const optional = !options.full && process.env["CI"] === undefined;

  // Secrets in the branch's commits (HEAD's whole history with --full). Allow comments are off, so a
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

  if (matches(/\.(?:md|mdx|txt)$/)) {
    const mdFiles = runFull ? gitLines(["ls-files", "*.md"]).lines : matchingFiles(/\.md$/);
    if (mdFiles.length > 0) {
      steps.push({
        name: "lychee",
        program: "lychee",
        optional,
        args: ["--offline", "--no-progress", "--include-fragments", ...mdFiles],
      });
    }

    const proseFiles = runFull
      ? gitLines(["ls-files", "*.md", "*.txt"]).lines
      : matchingFiles(/\.(?:md|mdx|txt)$/);
    if (proseFiles.length > 0) {
      steps.push({
        name: "typos",
        program: "typos",
        optional,
        args: ["--format", "brief", "--force-exclude", ...proseFiles],
      });
    }
  }

  if (matches(/(?:^\.githooks\/|\.(?:sh|bash)$)/)) {
    const shFiles = runFull
      ? [...gitLines(["ls-files", "*.sh"]).lines, ...gitLines(["ls-files", ".githooks/*"]).lines].filter((f) =>
          existsSync(f),
        )
      : matchingFiles(/(?:^\.githooks\/|\.(?:sh|bash)$)/);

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
  }

  if (matches(/^\.github\/workflows\//)) {
    steps.push({
      name: "actionlint",
      program: "actionlint",
      args: [],
    });
  }

  if (matches(/^\.github\//)) {
    steps.push({
      name: "zizmor",
      program: "zizmor",
      args: [
        "--offline",
        "--persona=auditor",
        "--min-severity",
        "medium",
        "--strict-collection",
        "--no-ignores",
        "--no-config",
        ".github",
      ],
    });
  }

  // The coding-kit package's Opengrep taint rules (SSRF, path traversal). A full run follows request
  // input across files; a diff-aware run reads each changed file on its own, and --force-exclude
  // keeps named files under the same ignores (test folders, .semgrepignore) as a full run.
  const opengrepRules = "node_modules/coding-kit/opengrep";
  const scriptFile = /\.[cm]?[jt]sx?$/;
  if (existsSync(opengrepRules) && matches(scriptFile)) {
    const changed = matchingFiles(scriptFile);
    const targets = runFull ? ["--enable-interfile", "."] : changed.length > 0 ? ["--force-exclude", ...changed] : [];
    if (targets.length > 0) {
      steps.push({
        name: "opengrep",
        program: "opengrep",
        optional,
        args: ["scan", "--config", opengrepRules, "--no-rewrite-rule-ids", "--error", "--quiet", ...targets],
      });
    }
  }

  if (existsSync("buf.yaml") && matches(/(?:\.proto|(?:^|\/)buf\.(?:yaml|lock))$/)) {
    steps.push(...bufSteps(options.baseRef));
  }

  if (existsSync("turbo.json") && matches(/(?:\.(?:ts|tsx|js|jsx|mjs|cjs|json)$|^pnpm-lock\.yaml$)/)) {
    const turboArgs = options.full
      ? ["exec", "turbo", "run", "typecheck", "lint", "test"]
      : ["exec", "turbo", "run", "typecheck", "lint", "test", "--affected"];
    steps.push({
      name: options.full ? "turbo (full)" : "turbo (affected)",
      program: "pnpm",
      args: turboArgs,
      heavy: options.full,
    });
  } else if (existsSync("package.json") && matches(/\.(?:ts|tsx|js|jsx|mjs|cjs|json)$/)) {
    for (const script of ["typecheck", "lint", "test"] as const) {
      if (hasPackageScript(script)) {
        steps.push({
          name: `pnpm ${script}`,
          program: "pnpm",
          args: ["run", script],
          heavy: script === "test" && options.full,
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
  ].some(
    (name) => existsSync(name),
  );
  if (hasKnipConfig && matches(/\.(?:ts|tsx|js|jsx|mjs|cjs|json)$/)) {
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

  // pnpm steps share node_modules and build output, so each waits for the one before it.
  const pnpm = steps.filter(({ program }) => program === "pnpm");
  return steps.map((step) => {
    const before = pnpm[pnpm.indexOf(step) - 1];
    return before === undefined ? step : { ...step, after: before.name };
  });
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  warnOnToolVersionDrift(options.quiet);
  const detected = options.full
    ? { fallbackFull: true, files: [] as readonly string[] }
    : detectChangedFiles(options.baseRef);
  const tsFiles = (options.full || detected.fallbackFull
    ? [
        ...new Set([
          ...gitLines(["ls-files", "*.ts", "*.tsx", "*.js", "*.jsx", "*.mts", "*.mjs", "*.cts", "*.cjs"]).lines,
          ...gitLines(["ls-files", "--others", "--exclude-standard"]).lines.filter((file) =>
            /\.(?:[cm]?[tj]sx?)$/.test(file),
          ),
        ]),
      ]
    : detected.files.filter((file) => /\.(?:[cm]?[tj]sx?)$/.test(file))
  ).filter((file) => existsSync(file));
  const disableViolations = tsFiles.flatMap((file) => findDisallowedDisables(file, readFileSync(file, "utf8")));
  if (disableViolations.length > 0) {
    console.error("FAIL  locked disable directives");
    for (const violation of disableViolations) {
      console.error(`  ${violation}`);
    }
    process.exit(1);
  }

  const stepEnv = buildStepEnv(process.env, options);
  const allSteps = buildSteps(options).filter((step) => !(options.fast && step.heavy === true));
  const selection = selectStepsByPart(allSteps, options.part);
  if (selection.error !== undefined) {
    console.error(selection.error);
    process.exit(2);
  }
  const steps = selection.matched;
  const lightSteps = steps.filter((step) => step.heavy !== true);
  const heavySteps = steps.filter((step) => step.heavy === true);

  let failed = await runSteps(lightSteps, { quiet: options.quiet, env: stepEnv });

  if (heavySteps.length > 0) {
    failed += await withSuiteLock({ name: "verify-full" }, async () =>
      runSteps(heavySteps, { quiet: options.quiet, env: stepEnv, limit: 1 }),
    );
  }

  if (failed > 0) {
    console.error(`\nverify: ${String(failed)} of ${String(steps.length)} checks failed`);
    process.exit(1);
  }
}

const invoked = process.argv[1];
if (invoked !== undefined && path.resolve(invoked) === path.resolve(fileURLToPath(import.meta.url))) {
  await main();
}
