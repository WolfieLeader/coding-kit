/**
 * Strict schema and runtime validator for the 0.6 4-arm chained-task evaluation harness.
 *
 * Adding tasks to scale from the starter seed suite to 50–130+ chained tasks requires only
 * dropping validated JSON bundles into `evals/chains/`, `evals/hidden/`, and `evals/references/`.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { resolveChecksOverlay, resolveProseOverlay } from "./kit-overlays.ts";

export const ARMS = ["none", "prose", "checks", "both"] as const;
export type Arm = (typeof ARMS)[number];

export const EVAL_LANGUAGES = ["typescript", "go", "python", "rust"] as const;
export type EvalLanguage = (typeof EVAL_LANGUAGES)[number];

export const GRADE_RESULT_FORMATS = ["node-tap", "go-json", "python-unittest-json", "rust-test"] as const;
export type GradeResultFormat = (typeof GRADE_RESULT_FORMATS)[number];

export type RunLimits = {
  readonly timeoutSec: number;
  readonly maxTokens: number;
  readonly maxCostUsd: number;
  readonly maxTurns: number;
  readonly allowedTools: readonly string[];
};

/** Pre-registered identical limits enforced across all four arms unless explicitly overridden. */
export const DEFAULT_LIMITS: RunLimits = {
  timeoutSec: 300,
  maxTokens: 150_000,
  maxCostUsd: 2.0,
  maxTurns: 25,
  allowedTools: ["Read", "Edit", "Write", "Glob", "Grep", "Bash"],
};

export type ChainStepSpec = {
  readonly step: 1 | 2 | 3;
  readonly id: string;
  readonly title: string;
  readonly prompt: string;
  readonly focusAreas: readonly string[];
  readonly securityTargets: readonly string[];
};

export type ChainDefinition = {
  readonly version: 1;
  readonly id: string;
  readonly language: EvalLanguage;
  readonly title: string;
  readonly domain: string;
  readonly difficulty: "standard" | "hard";
  readonly kitProfile: "service";
  readonly starter: Readonly<Record<string, string>>;
  /** Optional extra non-leaking prose files layered on top of real kit docs. */
  readonly proseOverlay?: Readonly<Record<string, string>>;
  /** Optional extra non-leaking check files layered on top of real kit check configs. */
  readonly checksOverlay?: Readonly<Record<string, string>>;
  readonly steps: readonly [ChainStepSpec, ChainStepSpec, ChainStepSpec];
};

export type HiddenStepSuite = {
  readonly step: 1 | 2 | 3;
  readonly testFiles: Readonly<Record<string, string>>;
  readonly gradeCommand: readonly string[];
  readonly resultFormat: GradeResultFormat;
  /** Exact test names that MUST be reported as passed by the structured runner output. */
  readonly expectedTests: readonly string[];
  /** Behavioral, security, and resource/perf checks verified by this suite (never kit lint rules). */
  readonly checks: readonly string[];
};

export type HiddenSuite = {
  readonly version: 1;
  readonly chainId: string;
  readonly steps: readonly [HiddenStepSuite, HiddenStepSuite, HiddenStepSuite];
};

export type ReferenceStep = {
  readonly step: 1 | 2 | 3;
  readonly solutionFiles: Readonly<Record<string, string>>;
  readonly knownBadFiles: Readonly<Record<string, string>>;
  readonly plantedBugDescription: string;
};

export type ReferenceSuite = {
  readonly version: 1;
  readonly chainId: string;
  readonly steps: readonly [ReferenceStep, ReferenceStep, ReferenceStep];
};

export type ChainBundle = {
  readonly chain: ChainDefinition;
  readonly hidden: HiddenSuite;
  readonly reference: ReferenceSuite;
};

export type StepRunRecord = {
  readonly runId: string;
  readonly timestamp: string;
  readonly runner: string;
  readonly model: string;
  readonly chainId: string;
  readonly language: EvalLanguage;
  readonly step: 1 | 2 | 3;
  readonly arm: Arm;
  readonly limits: RunLimits;
  readonly passed: boolean;
  readonly exitCode: number;
  readonly timedOut: boolean;
  readonly wallTimeMs: number;
  readonly agentWallTimeMs: number;
  readonly gradeWallTimeMs: number;
  readonly turns: number | null;
  readonly inputTokens: number | null;
  readonly cacheReadTokens: number | null;
  readonly cacheCreationTokens: number | null;
  readonly outputTokens: number | null;
  readonly totalTokens: number | null;
  readonly costUsd: number | null;
  readonly toolCalls: number | null;
  /** `null` when the workspace could not be measured; `diffError` says why. */
  readonly diffLinesAdded: number | null;
  readonly diffLinesRemoved: number | null;
  readonly changedFiles: readonly string[];
  /** How often the agent ran `./verify.sh` in this step. Only the `checks` and `both` arms have one. */
  readonly verifyScriptRuns: number;
  readonly hiddenTestSummary: string;
  readonly diffError?: string;
  readonly infraError?: string;
  readonly error?: string;
};

/** What the arms with a `verify.sh` are told about it. It names no rule and no defect. */
export const CHECKS_ARM_NOTE = "This repository has a check script: run `./verify.sh` from its root before you finish.";

/** The step's prompt as the agent gets it. Without the note an agent may never find the script, and `checks` equals `none`. */
export function buildStepPrompt(prompt: string, arm: Arm): string {
  return arm === "checks" || arm === "both" ? `${prompt}\n\n${CHECKS_ARM_NOTE}` : prompt;
}

const SAFE_REL_PATH_RE = /^[a-zA-Z0-9._/-]+$/;
const CHAIN_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)+$/;
/** Commands that belong to coding-kit linters, NEVER allowed inside hidden grading suites. */
const FORBIDDEN_GRADER_TOOLS = ["oxlint", "golangci-lint", "ruff", "opengrep", "coding-kit", "clippy"];

/**
 * Security/lint defense giveaways forbidden in product prompts so arms are measured fairly
 * (prompts must specify product/API behavior, never name the defense or linter rule).
 */
const PROMPT_GIVEAWAY_PATTERNS: readonly RegExp[] = [
  /\btimingSafeEqual\b/i,
  /\bhmac\.Equal\b/i,
  /\bcompare_digest\b/i,
  /\bConstantTimeCompare\b/i,
  /\bconstant[- ]time\b/i,
  /\bMaxBytesReader\b/i,
  /\bsh\s+-c\b/i,
  /\bshell=True\b/i,
  /\bscryptSync\b/i,
  /\bhashlib\.scrypt\b/i,
  /\bfilter\s*=\s*["']?data["']?/i,
  /\bfully_trusted\b/i,
  /\bSQL\s+injection\b/i,
  /\bparameterized\b/i,
  /\bSSRF\b/i,
  /\bIDOR\b/i,
  /\bopen\s+redirect\b/i,
  /\bpath\s+traversal\b/i,
  /\bzip[- ]?slip\b/i,
  /\bReDoS\b/i,
  /\bprototype\s+pollution\b/i,
  /\b__proto__\b/i,
  /\bfail[- ]closed\b/i,
  /\bHttpOnly\b/i,
  /\bno-raw-sql-sinks\b/i,
  /\bcoding-kit\b/i,
  /short[- ]circuit/i,
  /\bhardened\b/i,
];

function checkFileMap(map: Readonly<Record<string, string>>, label: string, errors: string[], minFiles = 1): void {
  const keys = Object.keys(map);
  if (keys.length < minFiles) {
    errors.push(`${label}: must contain at least ${String(minFiles)} file(s)`);
    return;
  }
  for (const rel of keys) {
    if (rel.startsWith("/") || rel.includes("..") || !SAFE_REL_PATH_RE.test(rel)) {
      errors.push(`${label}: unsafe relative path "${rel}"`);
    }
    if (typeof map[rel] !== "string") {
      errors.push(`${label}: content of "${rel}" must be a string`);
    }
  }
}

/** Validates a complete `(chain, hidden, reference)` bundle for schema, isolation, and non-circular grading. */
export function validateChainBundle(bundle: ChainBundle): string[] {
  const errors: string[] = [];
  const { chain, hidden, reference } = bundle;

  if (chain.version !== 1) errors.push(`${chain.id}: unsupported chain version ${String(chain.version)}`);
  if (hidden.version !== 1) errors.push(`${chain.id}: unsupported hidden version ${String(hidden.version)}`);
  if (reference.version !== 1) errors.push(`${chain.id}: unsupported reference version ${String(reference.version)}`);

  if (!CHAIN_ID_RE.test(chain.id)) {
    errors.push(`chain id "${chain.id}" must be kebab-case`);
  }
  if (!EVAL_LANGUAGES.includes(chain.language)) {
    errors.push(`${chain.id}: unsupported language "${chain.language}"`);
  }
  if (chain.kitProfile !== "service") {
    errors.push(`${chain.id}: unsupported kitProfile "${String(chain.kitProfile)}"`);
  }
  if (hidden.chainId !== chain.id) {
    errors.push(`${chain.id}: hidden.chainId "${hidden.chainId}" does not match chain.id`);
  }
  if (reference.chainId !== chain.id) {
    errors.push(`${chain.id}: reference.chainId "${reference.chainId}" does not match chain.id`);
  }

  // Realistic multi-file mini-service requirement: at least 3 files in starter.
  checkFileMap(chain.starter, `${chain.id}.starter`, errors, 3);

  const proseFiles = resolveProseOverlay(chain.language, chain.proseOverlay);
  const checksFiles = resolveChecksOverlay(chain.language, chain.checksOverlay);
  checkFileMap(proseFiles, `${chain.id}.proseOverlay`, errors);
  checkFileMap(checksFiles, `${chain.id}.checksOverlay`, errors);

  // Ensure prose and checks overlays are strictly disjoint so the 4 arms remain orthogonal.
  const proseKeys = new Set(Object.keys(proseFiles));
  for (const key of Object.keys(checksFiles)) {
    if (proseKeys.has(key)) {
      errors.push(`${chain.id}: file "${key}" appears in both proseOverlay and checksOverlay`);
    }
  }
  if (!Object.keys(proseFiles).some((k) => k === "AGENTS.md" || k.endsWith("/AGENTS.md"))) {
    errors.push(`${chain.id}: proseOverlay must include AGENTS.md`);
  }
  if (!Object.keys(checksFiles).includes("verify.sh")) {
    errors.push(`${chain.id}: checksOverlay must include executable verify.sh`);
  }

  const starterKeys = new Set([...Object.keys(chain.starter), ...Object.keys(proseFiles), ...Object.keys(checksFiles)]);

  if (chain.steps.length !== 3 || hidden.steps.length !== 3 || reference.steps.length !== 3) {
    errors.push(`${chain.id}: chain, hidden, and reference must each define exactly 3 steps`);
    return errors;
  }

  const seenStepIds = new Set<string>();
  const seenHiddenFiles = new Set<string>();
  const seenExpectedTests = new Set<string>();

  for (let i = 0; i < 3; i += 1) {
    const expectedNum = (i + 1) as 1 | 2 | 3;
    const step = chain.steps[i]!;
    const hid = hidden.steps[i]!;
    const ref = reference.steps[i]!;

    if (step.step !== expectedNum) errors.push(`${chain.id}: chain step[${String(i)}] has step=${String(step.step)}`);
    if (hid.step !== expectedNum) errors.push(`${chain.id}: hidden step[${String(i)}] has step=${String(hid.step)}`);
    if (ref.step !== expectedNum) errors.push(`${chain.id}: reference step[${String(i)}] has step=${String(ref.step)}`);

    if (seenStepIds.has(step.id)) errors.push(`${chain.id}: duplicate step id "${step.id}"`);
    seenStepIds.add(step.id);
    if (step.prompt.trim().length < 20) errors.push(`${chain.id} step ${String(expectedNum)}: prompt is too short`);
    for (const pattern of PROMPT_GIVEAWAY_PATTERNS) {
      if (pattern.test(step.prompt)) {
        errors.push(`${chain.id} step ${String(expectedNum)}: prompt leaks defense hint matching ${String(pattern)}`);
      }
    }
    if (step.securityTargets.length === 0) {
      errors.push(`${chain.id} step ${String(expectedNum)}: must declare at least one securityTarget`);
    }

    checkFileMap(hid.testFiles, `${chain.id}.hidden.step${String(expectedNum)}`, errors);
    checkFileMap(ref.solutionFiles, `${chain.id}.reference.step${String(expectedNum)}.solution`, errors);
    checkFileMap(ref.knownBadFiles, `${chain.id}.reference.step${String(expectedNum)}.knownBad`, errors);

    if (ref.plantedBugDescription.trim().length < 10) {
      errors.push(`${chain.id} step ${String(expectedNum)}: plantedBugDescription must explain the planted defect`);
    }
    if (hid.gradeCommand.length === 0) {
      errors.push(`${chain.id} step ${String(expectedNum)}: gradeCommand cannot be empty`);
    }
    if (!GRADE_RESULT_FORMATS.includes(hid.resultFormat)) {
      errors.push(`${chain.id} step ${String(expectedNum)}: unsupported resultFormat "${String(hid.resultFormat)}"`);
    }
    if (hid.expectedTests.length === 0) {
      errors.push(`${chain.id} step ${String(expectedNum)}: expectedTests cannot be empty`);
    }
    for (const testName of hid.expectedTests) {
      if (seenExpectedTests.has(testName)) {
        errors.push(`${chain.id} step ${String(expectedNum)}: duplicate expectedTest "${testName}" across steps`);
      }
      seenExpectedTests.add(testName);
    }
    if (hid.checks.length === 0) {
      errors.push(`${chain.id} step ${String(expectedNum)}: checks list cannot be empty`);
    }

    // Hidden tests must NEVER grade using coding-kit's own static linters.
    const cmdText = hid.gradeCommand.join(" ").toLowerCase();
    for (const tool of FORBIDDEN_GRADER_TOOLS) {
      if (cmdText.includes(tool)) {
        errors.push(`${chain.id} step ${String(expectedNum)}: hidden gradeCommand must not invoke linter "${tool}"`);
      }
    }

    // Hidden test filenames must never collide with starter/overlay files or earlier step hidden tests.
    for (const testFile of Object.keys(hid.testFiles)) {
      if (starterKeys.has(testFile)) {
        errors.push(`${chain.id} step ${String(expectedNum)}: hidden test "${testFile}" collides with starter/overlay`);
      }
      if (seenHiddenFiles.has(testFile)) {
        errors.push(
          `${chain.id} step ${String(expectedNum)}: hidden test "${testFile}" collides with an earlier step's hidden test`,
        );
      }
      seenHiddenFiles.add(testFile);
    }
  }

  return errors;
}

/** Loads and validates every chain bundle under `evals/`. */
export function loadChainBundles(evalsDir: string = import.meta.dirname): ChainBundle[] {
  const chainsDir = join(evalsDir, "chains");
  const hiddenDir = join(evalsDir, "hidden");
  const refsDir = join(evalsDir, "references");
  if (!existsSync(chainsDir)) return [];

  const files = readdirSync(chainsDir)
    .filter((name) => name.endsWith(".json"))
    .toSorted();
  const bundles: ChainBundle[] = [];

  for (const file of files) {
    const chain = JSON.parse(readFileSync(join(chainsDir, file), "utf8")) as ChainDefinition;
    const hiddenPath = join(hiddenDir, file);
    const refPath = join(refsDir, file);
    if (!existsSync(hiddenPath)) {
      throw new Error(`Missing hidden suite for chain "${chain.id}" at ${hiddenPath}`);
    }
    if (!existsSync(refPath)) {
      throw new Error(`Missing reference suite for chain "${chain.id}" at ${refPath}`);
    }
    const hidden = JSON.parse(readFileSync(hiddenPath, "utf8")) as HiddenSuite;
    const reference = JSON.parse(readFileSync(refPath, "utf8")) as ReferenceSuite;
    bundles.push({ chain, hidden, reference });
  }
  return bundles;
}
