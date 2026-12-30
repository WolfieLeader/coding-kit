/**
 * Pluggable agent runner adapters with zero wrapper lock-in, strict config/env isolation,
 * accurate cache-inclusive token accounting, nullable unknown metrics, infra-error detection,
 * a count of the `./verify.sh` runs, and container isolation.
 *
 * Supports:
 *   - `claude`:        Claude Code CLI (`claude -p ... --output-format json ...`)
 *   - `codex`:         OpenAI Codex CLI (`codex exec --json --sandbox workspace-write ...`)
 *   - `gemini`:        Gemini CLI (`gemini -p ... --output-format json --approval-mode yolo`)
 *   - `command`:       Arbitrary user command (`--cmd="..."`) with clean non-leaking `EVAL_*` env
 *   - `mock-solution`: Offline deterministic mock that writes the chain's reference solution
 *   - `mock-bad`:      Offline deterministic mock that writes the chain's known-bad implementation
 *   - `mock-arm-sim`:  Offline deterministic arm-aware mock for end-to-end harness & report testing
 */
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";

import { applyFiles } from "./arms.ts";
import { prepareKitToolsDir } from "./kit-overlays.ts";
import {
  CONTAINER_WORKDIR,
  containerRunArgs,
  newContainerName,
  pickHostEnv,
  runProcess,
  TOOL_ENV_KEYS,
} from "./process.ts";
import type { Arm, EvalLanguage, ReferenceSuite, RunLimits } from "./schema.ts";

export type RunnerKind = "claude" | "codex" | "gemini" | "command" | "mock-solution" | "mock-bad" | "mock-arm-sim";

export type AgentInvocation = {
  readonly workdir: string;
  readonly prompt: string;
  readonly arm: Arm;
  readonly chainId: string;
  readonly step: 1 | 2 | 3;
  readonly language: EvalLanguage;
  readonly limits: RunLimits;
  readonly model: string;
  readonly reference?: ReferenceSuite;
  readonly customCommand?: string;
  /** Optional Docker image built from `evals/Dockerfile` for container-isolated execution. */
  readonly dockerImage?: string;
  readonly dockerNetwork?: "none" | "bridge";
};

export type ParsedMetrics = {
  readonly turns: number | null;
  readonly inputTokens: number | null;
  readonly cacheReadTokens: number | null;
  readonly cacheCreationTokens: number | null;
  readonly outputTokens: number | null;
  readonly totalTokens: number | null;
  readonly costUsd: number | null;
  readonly toolCalls: number | null;
  readonly parsedValidResponse: boolean;
  /** Non-budget CLI failure such as Claude `is_error: true` or Codex `turn.failed`. */
  readonly fatalCliError?: string;
};

export type AgentResult = {
  readonly exitCode: number;
  readonly timedOut: boolean;
  readonly wallTimeMs: number;
  readonly turns: number | null;
  readonly inputTokens: number | null;
  readonly cacheReadTokens: number | null;
  readonly cacheCreationTokens: number | null;
  readonly outputTokens: number | null;
  readonly totalTokens: number | null;
  readonly costUsd: number | null;
  readonly toolCalls: number | null;
  readonly verifyScriptRuns: number;
  readonly stdout: string;
  readonly stderr: string;
  /** Set on missing binary, spawn failure, container failure, or live CLI error (`is_error`, `turn.failed`). */
  readonly infraError?: string;
};

export type AgentAdapter = {
  readonly name: RunnerKind;
  readonly run: (inv: AgentInvocation) => Promise<AgentResult>;
};

const EMPTY_METRICS: ParsedMetrics = {
  turns: null,
  inputTokens: null,
  cacheReadTokens: null,
  cacheCreationTokens: null,
  outputTokens: null,
  totalTokens: null,
  costUsd: null,
  toolCalls: null,
  parsedValidResponse: false,
};

/** Claude reports these with `is_error: true` too, but the agent worked and ran out: that is a result of the task. */
const CLAUDE_LIMIT_SUBTYPES: readonly unknown[] = ["error_max_turns", "error_max_budget_usd"];

function finiteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function sumNonNull(values: readonly (number | null)[]): number | null {
  let hasAny = false;
  let total = 0;
  for (const v of values) {
    if (v !== null) {
      hasAny = true;
      total += v;
    }
  }
  return hasAny ? total : null;
}

type RawMetricsObj = {
  readonly type?: string;
  readonly subtype?: string;
  readonly turns?: unknown;
  readonly num_turns?: unknown;
  readonly inputTokens?: unknown;
  readonly cacheReadTokens?: unknown;
  readonly cacheCreationTokens?: unknown;
  readonly outputTokens?: unknown;
  readonly totalTokens?: unknown;
  readonly costUsd?: unknown;
  readonly total_cost_usd?: unknown;
  readonly toolCalls?: unknown;
  readonly result?: unknown;
  readonly response?: unknown;
  readonly is_error?: unknown;
  readonly message?: unknown;
  readonly errors?: unknown;
  readonly error?: { readonly message?: unknown } | string;
  readonly item?: { readonly type?: string };
  readonly usage?: {
    readonly input_tokens?: unknown;
    readonly cached_input_tokens?: unknown;
    readonly cache_read_input_tokens?: unknown;
    readonly cache_creation_input_tokens?: unknown;
    readonly output_tokens?: unknown;
    readonly prompt_tokens?: unknown;
    readonly completion_tokens?: unknown;
  };
  readonly stats?: {
    readonly models?: Readonly<
      Record<
        string,
        {
          readonly tokens?: {
            readonly prompt?: unknown;
            readonly candidates?: unknown;
            readonly cached?: unknown;
            readonly total?: unknown;
          };
        }
      >
    >;
    readonly tools?: { readonly totalCalls?: unknown };
  };
};

function extractErrorText(obj: RawMetricsObj): string {
  if (typeof obj.error === "string" && obj.error.trim() !== "") return obj.error.trim();
  if (typeof obj.error === "object" && obj.error !== null && typeof obj.error.message === "string") {
    return obj.error.message.trim();
  }
  if (typeof obj.message === "string" && obj.message.trim() !== "") return obj.message.trim();
  if (typeof obj.result === "string" && obj.result.trim() !== "") return obj.result.trim();
  if (Array.isArray(obj.errors) && obj.errors.length > 0) return obj.errors.map(String).join("; ");
  return obj.subtype ?? obj.type ?? "unknown CLI error";
}

/**
 * Parses usage/turn/cost metrics and fatal CLI errors from Claude JSON, Codex JSONL,
 * Gemini JSON, or a sidecar JSON file.
 *
 * - Claude: `input_tokens` is non-cached input, so `totalTokens` sums
 *   `input_tokens + cache_read_input_tokens + cache_creation_input_tokens + output_tokens`.
 *   `type === "result"` with `is_error === true` sets `fatalCliError` EXCEPT for budget/max-turns limits.
 * - Codex JSONL: `cached_input_tokens` is a SUBSET of `input_tokens` (per Codex protocol),
 *   so `totalTokens` sums `input_tokens + output_tokens` (never double-counting cached tokens).
 *   A last turn that failed sets `fatalCliError`. An `error` event alone may be a retry that then worked.
 * - Never fabricates `1` turn or `$0` cost: genuinely unreported metrics remain `null`.
 */
export function parseMetricsJson(text: string): ParsedMetrics {
  const trimmed = text.trim();
  if (trimmed === "") return EMPTY_METRICS;

  // 1. Try single JSON document first (Claude `--output-format json`, Gemini `--output-format json`, sidecar file).
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const obj = JSON.parse(trimmed) as RawMetricsObj;
      // Gemini CLI `--output-format json`: `{ response, stats: { models: { ... }, tools: { totalCalls } } }`
      if (obj.stats?.models !== undefined) {
        let prompt = 0;
        let cached = 0;
        let candidates = 0;
        let total = 0;
        let sawModel = false;
        for (const m of Object.values(obj.stats.models)) {
          if (m.tokens === undefined) continue;
          sawModel = true;
          prompt += finiteOrNull(m.tokens.prompt) ?? 0;
          cached += finiteOrNull(m.tokens.cached) ?? 0;
          candidates += finiteOrNull(m.tokens.candidates) ?? 0;
          total += finiteOrNull(m.tokens.total) ?? 0;
        }
        const toolCalls = finiteOrNull(obj.stats.tools?.totalCalls);
        const fatalCliError =
          obj.error !== undefined ? `gemini CLI error: ${extractErrorText(obj).slice(0, 300)}` : undefined;
        return {
          turns: null,
          inputTokens: sawModel ? prompt : null,
          cacheReadTokens: sawModel ? cached : null,
          cacheCreationTokens: null,
          outputTokens: sawModel ? candidates : null,
          totalTokens: sawModel ? (total > 0 ? total : prompt + candidates) : null,
          costUsd: null,
          toolCalls,
          parsedValidResponse: obj.response !== undefined || sawModel,
          ...(fatalCliError !== undefined ? { fatalCliError } : {}),
        };
      }

      // Claude CLI `--output-format json` or sidecar metrics JSON.
      const inputTokens =
        finiteOrNull(obj.inputTokens) ??
        finiteOrNull(obj.usage?.input_tokens) ??
        finiteOrNull(obj.usage?.prompt_tokens);
      const cacheReadTokens =
        finiteOrNull(obj.cacheReadTokens) ??
        finiteOrNull(obj.usage?.cache_read_input_tokens) ??
        finiteOrNull(obj.usage?.cached_input_tokens);
      const cacheCreationTokens =
        finiteOrNull(obj.cacheCreationTokens) ?? finiteOrNull(obj.usage?.cache_creation_input_tokens);
      const outputTokens =
        finiteOrNull(obj.outputTokens) ??
        finiteOrNull(obj.usage?.output_tokens) ??
        finiteOrNull(obj.usage?.completion_tokens);
      const totalTokens =
        finiteOrNull(obj.totalTokens) ?? sumNonNull([inputTokens, cacheReadTokens, cacheCreationTokens, outputTokens]);
      const costUsd = finiteOrNull(obj.costUsd) ?? finiteOrNull(obj.total_cost_usd);
      const turns = finiteOrNull(obj.turns) ?? finiteOrNull(obj.num_turns);
      const toolCalls = finiteOrNull(obj.toolCalls);
      const parsedValidResponse =
        obj.type === "result" || obj.result !== undefined || turns !== null || totalTokens !== null || costUsd !== null;

      let fatalCliError: string | undefined;
      if (obj.type === "result" && obj.is_error === true && !CLAUDE_LIMIT_SUBTYPES.includes(obj.subtype)) {
        fatalCliError = `claude is_error=true (${obj.subtype ?? "error"}): ${extractErrorText(obj).slice(0, 300)}`;
      } else if (obj.type === "turn.failed" || obj.type === "error") {
        fatalCliError = `codex ${obj.type}: ${extractErrorText(obj).slice(0, 300)}`;
      }

      return {
        turns,
        inputTokens,
        cacheReadTokens,
        cacheCreationTokens,
        outputTokens,
        totalTokens,
        costUsd,
        toolCalls,
        parsedValidResponse,
        ...(fatalCliError !== undefined ? { fatalCliError } : {}),
      };
    } catch {
      // Fall through to JSONL parsing.
    }
  }

  // 2. Parse JSONL event stream (Codex `exec --json` or Claude `stream-json`).
  let codexTurns = 0;
  let codexInput = 0;
  let codexCached = 0;
  let codexOutput = 0;
  let codexToolCalls = 0;
  let sawCodexUsage = false;
  let sawAnyEvent = false;
  let fatalCliError: string | undefined;
  let lastResultObj: RawMetricsObj | undefined;

  for (const rawLine of trimmed.split("\n")) {
    const line = rawLine.trim();
    if (!line.startsWith("{")) continue;
    try {
      const ev = JSON.parse(line) as RawMetricsObj;
      sawAnyEvent = true;
      if (ev.type === "turn.failed" || ev.type === "error") {
        fatalCliError = `codex ${ev.type}: ${extractErrorText(ev).slice(0, 300)}`;
      } else if (ev.type === "turn.completed") {
        fatalCliError = undefined;
        codexTurns += 1;
        const inp = finiteOrNull(ev.usage?.input_tokens);
        const cached = finiteOrNull(ev.usage?.cached_input_tokens);
        const out = finiteOrNull(ev.usage?.output_tokens);
        if (inp !== null || cached !== null || out !== null) {
          sawCodexUsage = true;
          codexInput += inp ?? 0;
          codexCached += cached ?? 0;
          codexOutput += out ?? 0;
        }
      } else if (ev.type === "item.completed") {
        // The stream goes on, so an earlier error was a retry that worked.
        fatalCliError = undefined;
        if (["command_execution", "file_change", "mcp_tool_call"].includes(ev.item?.type ?? "")) codexToolCalls += 1;
      } else if (ev.type === "result" || ev.usage !== undefined || ev.total_cost_usd !== undefined) {
        lastResultObj = ev;
      }
    } catch {
      continue;
    }
  }

  if (codexTurns > 0 || fatalCliError !== undefined) {
    const inputTokens = sawCodexUsage ? codexInput : null;
    const cacheReadTokens = sawCodexUsage ? codexCached : null;
    const outputTokens = sawCodexUsage ? codexOutput : null;
    // In Codex (`protocol.rs`), `cached_input_tokens` is a subset of `input_tokens`; do not add both.
    return {
      turns: codexTurns > 0 ? codexTurns : null,
      inputTokens,
      cacheReadTokens,
      cacheCreationTokens: null,
      outputTokens,
      totalTokens: sumNonNull([inputTokens, outputTokens]),
      costUsd: null,
      toolCalls: codexTurns > 0 ? codexToolCalls : null,
      parsedValidResponse: codexTurns > 0,
      ...(fatalCliError !== undefined ? { fatalCliError } : {}),
    };
  }

  if (lastResultObj !== undefined) {
    return parseMetricsJson(JSON.stringify(lastResultObj));
  }

  return sawAnyEvent ? { ...EMPTY_METRICS, parsedValidResponse: true } : EMPTY_METRICS;
}

const API_KEY_VARS: readonly string[] = [
  "ANTHROPIC_API_KEY",
  "OPENAI_API_KEY",
  "CODEX_API_KEY",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
];
const AGENT_ENV_KEYS: readonly string[] = [
  ...TOOL_ENV_KEYS,
  ...API_KEY_VARS,
  "USER",
  "LOGNAME",
  "SHELL",
  "TERM",
  "NO_COLOR",
];

/**
 * Builds a clean, allowlisted environment for untrusted external agent processes.
 * Deliberately strips `EVAL_CHAIN`, `EVAL_STEP`, `EVAL_ARM`, `PWD`, `OLDPWD`, `INIT_CWD`,
 * `npm_*`, `PNPM_*`, `GIT_*`, and isolates host git configs so an untrusted runner cannot read
 * task IDs or discover the repository root from inherited environment variables.
 */
export function buildIsolatedChildEnv(options: {
  readonly workdir: string;
  readonly promptFile: string;
  readonly metricsFile: string;
  readonly verifyLogFile: string;
  readonly limits: RunLimits;
  readonly toolsBinDir?: string;
}): NodeJS.ProcessEnv {
  const env = pickHostEnv(AGENT_ENV_KEYS);
  if (options.toolsBinDir !== undefined) {
    env["PATH"] = env["PATH"] !== undefined ? `${options.toolsBinDir}${delimiter}${env["PATH"]}` : options.toolsBinDir;
  }
  env["GOWORK"] = "off";
  env["GIT_CONFIG_GLOBAL"] = "/dev/null";
  env["GIT_CONFIG_SYSTEM"] = "/dev/null";
  env["EVAL_WORKDIR"] = options.workdir;
  env["EVAL_PROMPT_FILE"] = options.promptFile;
  env["EVAL_METRICS_FILE"] = options.metricsFile;
  env["EVAL_VERIFY_LOG"] = options.verifyLogFile;
  env["EVAL_TIMEOUT_SEC"] = String(options.limits.timeoutSec);
  env["EVAL_MAX_TURNS"] = String(options.limits.maxTurns);
  env["EVAL_MAX_TOKENS"] = String(options.limits.maxTokens);
  env["EVAL_MAX_COST_USD"] = String(options.limits.maxCostUsd);
  return env;
}

/**
 * Builds CLI arguments for Claude Code (`claude --help` verified):
 * - Allows non-interactive edits & tool execution via `--permission-mode acceptEdits`,
 *   `--permission-prompts none`, `--tools`, and `--allowedTools`.
 * - Enforces `--max-budget-usd`.
 * - Isolates `~/.claude`: uses `--setting-sources ""` + `--safe-mode` on `none`/`checks`
 *   and `--setting-sources project` on `prose`/`both`, always with `--strict-mcp-config`,
 *   `--no-session-persistence`, and `--no-chrome`.
 */
export function buildClaudeArgs(inv: AgentInvocation): string[] {
  const toolsList = inv.limits.allowedTools.join(",");
  const hasProse = inv.arm === "prose" || inv.arm === "both";
  return [
    "-p",
    inv.prompt,
    "--output-format",
    "json",
    "--permission-mode",
    "acceptEdits",
    "--permission-prompts",
    "none",
    "--tools",
    toolsList,
    "--allowedTools",
    toolsList,
    "--max-budget-usd",
    String(inv.limits.maxCostUsd),
    "--strict-mcp-config",
    "--no-session-persistence",
    "--no-chrome",
    ...(hasProse ? ["--setting-sources", "project"] : ["--setting-sources", "", "--safe-mode"]),
    ...(inv.model !== "default" ? ["--model", inv.model] : []),
  ];
}

/**
 * Builds CLI arguments for OpenAI Codex (`codex exec --help` verified):
 * - On the host its own sandbox limits writes to the workspace. In a container that sandbox can't start
 *   (it needs a user namespace), and the container is the sandbox.
 * - Passes the workspace's path as the process sees it: `/workspace` in a container.
 * - Prevents user config/rules/memory leakage via `--ignore-user-config --ignore-rules --no-read-memories --no-subagents --ephemeral`.
 */
export function buildCodexArgs(inv: AgentInvocation): string[] {
  const inContainer = inv.dockerImage !== undefined;
  return [
    "exec",
    "--json",
    "--sandbox",
    inContainer ? "danger-full-access" : "workspace-write",
    "--ignore-user-config",
    "--ignore-rules",
    "--no-read-memories",
    "--no-subagents",
    "--ephemeral",
    "--skip-git-repo-check",
    "-C",
    inContainer ? CONTAINER_WORKDIR : inv.workdir,
    ...(inv.model !== "default" ? ["-m", inv.model] : []),
    inv.prompt,
  ];
}

/**
 * Builds CLI arguments for Gemini CLI (official headless docs verified):
 * - Headless JSON output + auto-approved tool execution (`--approval-mode yolo`) inside isolated workspace.
 * - Combined with an isolated `GEMINI_CLI_HOME` temp directory so `~/.gemini` never leaks.
 */
export function buildGeminiArgs(inv: AgentInvocation): string[] {
  return [
    "-p",
    inv.prompt,
    "--output-format",
    "json",
    "--approval-mode",
    "yolo",
    ...(inv.model !== "default" ? ["-m", inv.model] : []),
  ];
}

const CONTAINER_META_DIR = "/eval-meta";

/** The agent's container: the workspace, the prompt and result files, and the API keys the CLIs read. */
export function buildDockerArgs(options: {
  readonly image: string;
  readonly containerName: string;
  readonly network: "none" | "bridge";
  readonly workdir: string;
  readonly metaDir: string;
  readonly kitTools: boolean;
  readonly limits: RunLimits;
  readonly program: string;
  readonly args: readonly string[];
}): string[] {
  const { image, containerName, network, workdir, metaDir, kitTools, limits, program, args } = options;
  return containerRunArgs({
    image,
    name: containerName,
    network,
    workdir,
    kitTools,
    mounts: [`${metaDir}:${CONTAINER_META_DIR}`],
    env: [
      "GIT_CONFIG_GLOBAL=/dev/null",
      "GIT_CONFIG_SYSTEM=/dev/null",
      `CODEX_HOME=${CONTAINER_META_DIR}/codex-home`,
      `GEMINI_CLI_HOME=${CONTAINER_META_DIR}/gemini-home`,
      `EVAL_WORKDIR=${CONTAINER_WORKDIR}`,
      `EVAL_PROMPT_FILE=${CONTAINER_META_DIR}/prompt.md`,
      `EVAL_METRICS_FILE=${CONTAINER_META_DIR}/metrics.json`,
      `EVAL_VERIFY_LOG=${CONTAINER_META_DIR}/verify-runs.log`,
      `EVAL_TIMEOUT_SEC=${String(limits.timeoutSec)}`,
      `EVAL_MAX_TURNS=${String(limits.maxTurns)}`,
      `EVAL_MAX_TOKENS=${String(limits.maxTokens)}`,
      `EVAL_MAX_COST_USD=${String(limits.maxCostUsd)}`,
      ...API_KEY_VARS.filter((key) => process.env[key] !== undefined),
    ],
    program,
    args,
  });
}

/** Creates a temp CODEX_HOME carrying over ONLY auth credentials (never user AGENTS.md or config.toml). */
function prepareIsolatedCodexHome(metaDir: string, withAuth: boolean): string {
  const isolated = join(metaDir, "codex-home");
  mkdirSync(isolated, { recursive: true });
  const hostCodexHome = process.env["CODEX_HOME"] ?? join(homedir(), ".codex");
  const authSrc = join(hostCodexHome, "auth.json");
  if (withAuth && existsSync(authSrc)) {
    copyFileSync(authSrc, join(isolated, "auth.json"));
  }
  return isolated;
}

function countVerifyRuns(verifyLogFile: string): number {
  if (!existsSync(verifyLogFile)) return 0;
  return readFileSync(verifyLogFile, "utf8")
    .split("\n")
    .filter((line) => line.trim().startsWith("exit=")).length;
}

async function execAgentProcess(
  runnerName: RunnerKind,
  program: string,
  args: readonly string[],
  inv: AgentInvocation,
  isLiveCli: boolean,
): Promise<AgentResult> {
  const metaDir = mkdtempSync(join(tmpdir(), "eval-meta-"));
  try {
    const promptFile = join(metaDir, "prompt.md");
    const metricsFile = join(metaDir, "metrics.json");
    const verifyLogFile = join(metaDir, "verify-runs.log");
    writeFileSync(promptFile, inv.prompt);
    const codexHome = prepareIsolatedCodexHome(metaDir, runnerName === "codex");
    const geminiHome = join(metaDir, "gemini-home");
    mkdirSync(join(geminiHome, ".gemini"), { recursive: true });

    const kitTools = inv.arm === "checks" || inv.arm === "both";
    const containerName = inv.dockerImage === undefined ? undefined : newContainerName("agent");
    const run = await runProcess({
      cwd: inv.workdir,
      timeoutMs: inv.limits.timeoutSec * 1000,
      ...(inv.dockerImage === undefined || containerName === undefined
        ? {
            program,
            args,
            env: {
              ...buildIsolatedChildEnv({
                workdir: inv.workdir,
                promptFile,
                metricsFile,
                verifyLogFile,
                limits: inv.limits,
                ...(kitTools ? { toolsBinDir: join(prepareKitToolsDir([inv.language]), "bin") } : {}),
              }),
              ...(runnerName === "codex" ? { CODEX_HOME: codexHome } : {}),
              ...(runnerName === "gemini" ? { GEMINI_CLI_HOME: geminiHome } : {}),
            },
          }
        : {
            program: "docker",
            args: buildDockerArgs({
              image: inv.dockerImage,
              containerName,
              network: inv.dockerNetwork ?? "none",
              workdir: inv.workdir,
              metaDir,
              kitTools,
              limits: inv.limits,
              program,
              args,
            }),
            env: process.env,
            containerName,
          }),
    });

    const sidecar = existsSync(metricsFile) ? readFileSync(metricsFile, "utf8") : "";
    const { parsedValidResponse, fatalCliError, ...metrics } = parseMetricsJson(sidecar !== "" ? sidecar : run.stdout);
    const detail = run.stderr.trim().slice(0, 300) || run.stdout.trim().slice(0, 300);
    let infraError = run.spawnError;
    if (infraError === undefined && isLiveCli && fatalCliError !== undefined) {
      // After a timeout too: a CLI that was still reconnecting then never got to the task.
      infraError = fatalCliError;
    } else if (infraError === undefined && !run.timedOut) {
      if (run.exitCode === 127) {
        infraError = `runner "${runnerName}" executable not found (exit 127): ${detail}`;
      } else if (containerName !== undefined && (run.exitCode === 125 || run.exitCode === 126)) {
        infraError = `docker container execution failed (exit ${String(run.exitCode)}): ${detail}`;
      } else if (isLiveCli && run.exitCode !== 0 && !parsedValidResponse) {
        infraError = `runner "${runnerName}" crashed with exit ${String(run.exitCode)} and no valid agent response: ${detail}`;
      }
    }
    return {
      ...metrics,
      exitCode: run.exitCode,
      timedOut: run.timedOut,
      wallTimeMs: run.wallTimeMs,
      verifyScriptRuns: countVerifyRuns(verifyLogFile),
      stdout: run.stdout.slice(-8192),
      stderr: run.stderr.slice(-8192),
      ...(infraError !== undefined ? { infraError } : {}),
    };
  } finally {
    rmSync(metaDir, { recursive: true, force: true, maxRetries: 5 });
  }
}

function deterministicUnit(seed: string): number {
  const hex = createHash("sha256").update(seed).digest("hex").slice(0, 8);
  return Number.parseInt(hex, 16) / 0xffffffff;
}

/** Resolves a runner adapter by name. */
export function createAdapter(kind: RunnerKind): AgentAdapter {
  if (kind === "claude") {
    return {
      name: "claude",
      run: async (inv) => await execAgentProcess("claude", "claude", buildClaudeArgs(inv), inv, true),
    };
  }

  if (kind === "codex") {
    return {
      name: "codex",
      run: async (inv) => await execAgentProcess("codex", "codex", buildCodexArgs(inv), inv, true),
    };
  }

  if (kind === "gemini") {
    return {
      name: "gemini",
      run: async (inv) => await execAgentProcess("gemini", "gemini", buildGeminiArgs(inv), inv, true),
    };
  }

  if (kind === "command") {
    return {
      name: "command",
      run: async (inv) => {
        if (inv.customCommand === undefined || inv.customCommand.trim() === "") {
          throw new Error('Runner "command" requires --cmd="<shell command>"');
        }
        return await execAgentProcess("command", "sh", ["-c", inv.customCommand], inv, false);
      },
    };
  }

  if (kind === "mock-solution" || kind === "mock-bad") {
    return {
      name: kind,
      run: async (inv) => {
        const ref = inv.reference?.steps[inv.step - 1];
        if (ref === undefined) {
          throw new Error(`Mock runner "${kind}" requires reference suite for ${inv.chainId} step ${String(inv.step)}`);
        }
        const files = kind === "mock-solution" ? ref.solutionFiles : ref.knownBadFiles;
        applyFiles(inv.workdir, files);
        return {
          exitCode: 0,
          timedOut: false,
          wallTimeMs: 5,
          turns: 3,
          inputTokens: 4200,
          cacheReadTokens: 0,
          cacheCreationTokens: 0,
          outputTokens: 1100,
          totalTokens: 5300,
          costUsd: 0.03,
          toolCalls: 4,
          verifyScriptRuns: 0,
          stdout: `applied ${kind} for ${inv.chainId} step ${String(inv.step)}`,
          stderr: "",
        };
      },
    };
  }

  // `mock-arm-sim`: deterministic arm-aware simulator for offline dry-run & statistical report tests.
  const passThresholds: Readonly<Record<Arm, readonly [number, number, number]>> = {
    none: [0.55, 0.35, 0.25],
    prose: [0.65, 0.5, 0.4],
    checks: [0.8, 0.75, 0.7],
    both: [0.92, 0.88, 0.85],
  };

  return {
    name: "mock-arm-sim",
    run: async (inv) => {
      const ref = inv.reference?.steps[inv.step - 1];
      if (ref === undefined) {
        throw new Error(`mock-arm-sim requires reference suite for ${inv.chainId} step ${String(inv.step)}`);
      }
      const threshold = passThresholds[inv.arm][inv.step - 1] ?? 0.5;
      const roll = deterministicUnit(`${inv.chainId}:${String(inv.step)}:${inv.arm}`);
      const succeed = roll < threshold;
      applyFiles(inv.workdir, succeed ? ref.solutionFiles : ref.knownBadFiles);
      const armTurns: Readonly<Record<Arm, number>> = { none: 5, prose: 6, checks: 7, both: 7 };
      const turns = armTurns[inv.arm] + inv.step;
      const inputTokens = turns * 1800;
      const cacheReadTokens = turns * 600;
      const outputTokens = turns * 420;
      return {
        exitCode: 0,
        timedOut: false,
        wallTimeMs: 10 + turns * 2,
        turns,
        inputTokens,
        cacheReadTokens,
        cacheCreationTokens: 0,
        outputTokens,
        totalTokens: inputTokens + cacheReadTokens + outputTokens,
        costUsd: Number(((inputTokens * 3 + cacheReadTokens * 0.3 + outputTokens * 15) / 1_000_000).toFixed(4)),
        toolCalls: turns + 2,
        verifyScriptRuns: inv.arm === "checks" || inv.arm === "both" ? 2 : 0,
        stdout: `mock-arm-sim(${inv.arm}): ${succeed ? "solution" : "knownBad"}`,
        stderr: "",
      };
    },
  };
}
