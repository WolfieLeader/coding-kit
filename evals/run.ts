#!/usr/bin/env node
/**
 * 0.6 Empirical Evaluation Runner.
 *
 * Modes:
 *   node evals/run.ts --verify-hidden [--chains=...] [--lang=...] [--docker-image=...]
 *     Verifies red-before-green for every hidden test suite across cumulative chained steps
 *     (Step 1, Steps 1+2, Steps 1+2+3): known-bad MUST fail and reference solution MUST pass.
 *
 *   node evals/run.ts --verify-checks [--chains=...] [--lang=...] [--docker-image=...]
 *     Verifies that the `checks` arm's real `verify.sh` rejects planted static-catchable bugs
 *     and accepts every reference solution across all 3 steps.
 *
 *   node evals/run.ts --runner=mock-solution|mock-bad|mock-arm-sim|claude|codex|gemini|command \
 *     [--arms=none,prose,checks,both] [--chains=...] [--lang=...] [--model=...] [--cmd=...] \
 *     [--docker-image=...] [--docker-network=none|bridge] [--out=results.jsonl] \
 *     [--timeout=300] [--max-turns=25] [--max-cost=2.0]
 */
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { parseArgs } from "node:util";

import { createAdapter, type RunnerKind } from "./adapters.ts";
import {
  applyFiles,
  createStepDiffTracker,
  type DiffStats,
  gradeWorkspaceInIsolation,
  materializeArmWorkspace,
  type StepDiffTracker,
} from "./arms.ts";
import { prepareKitToolsDir } from "./kit-overlays.ts";
import {
  containerRunArgs,
  newContainerName,
  pickHostEnv,
  type ProcessResult,
  runProcess,
  TOOL_ENV_KEYS,
} from "./process.ts";
import {
  type Arm,
  ARMS,
  buildStepPrompt,
  type ChainBundle,
  DEFAULT_LIMITS,
  EVAL_LANGUAGES,
  type EvalLanguage,
  loadChainBundles,
  type RunLimits,
  type StepRunRecord,
  validateChainBundle,
} from "./schema.ts";

/** Enough for a cold `go test -race`. */
const GRADE_TIMEOUT_MS = 60_000;

export type EvalRunOptions = {
  readonly bundles: readonly ChainBundle[];
  readonly arms: readonly Arm[];
  readonly runner: RunnerKind;
  readonly model?: string;
  readonly customCommand?: string;
  readonly dockerImage?: string;
  readonly dockerNetwork?: "none" | "bridge";
  readonly limits?: RunLimits;
  readonly outPath?: string;
  readonly runId?: string;
};

export type HiddenVerificationItem = {
  readonly chainId: string;
  readonly step: 1 | 2 | 3;
  readonly knownBadFailed: boolean;
  readonly solutionPassed: boolean;
  readonly ok: boolean;
  readonly detail: string;
};

export type ChecksArmVerificationItem = {
  readonly chainId: string;
  readonly language: EvalLanguage;
  readonly solutionPassedAllSteps: boolean;
  readonly knownBadRejectedCount: number;
  readonly ok: boolean;
  readonly detail: string;
};

/** Runs a program in a folder the way `verify.sh` runs: with the kit tools on PATH, on the host or in the image. */
async function runWithKitTools(options: {
  readonly role: "checks" | "probe";
  readonly cwd: string;
  readonly languages: readonly EvalLanguage[];
  readonly timeoutMs: number;
  readonly program: string;
  readonly args: readonly string[];
  readonly dockerImage?: string | undefined;
}): Promise<ProcessResult> {
  const { role, cwd, languages, timeoutMs, program, args, dockerImage } = options;
  if (dockerImage === undefined) {
    const env = pickHostEnv(TOOL_ENV_KEYS);
    env["PATH"] = `${join(prepareKitToolsDir(languages), "bin")}${delimiter}${env["PATH"] ?? ""}`;
    return await runProcess({ program, args, cwd, timeoutMs, env: { ...env, GOWORK: "off" } });
  }
  const containerName = newContainerName(role);
  return await runProcess({
    program: "docker",
    args: containerRunArgs({
      image: dockerImage,
      name: containerName,
      network: "none",
      workdir: cwd,
      kitTools: true,
      program,
      args,
    }),
    cwd,
    timeoutMs,
    env: process.env,
    containerName,
  });
}

const TOOLCHAIN_PROBES: Readonly<Record<EvalLanguage, string>> = {
  typescript: "node --version && command -v opengrep",
  // Compiling the standard library for the race detector here keeps it out of the first grade's time.
  go: "go build -race std && command -v golangci-lint",
  python: `python3 -c 'import sys; sys.exit("needs Python 3.15 or later" if sys.version_info < (3, 15) else 0)' && command -v ruff opengrep`,
  rust: "rustc --version && command -v opengrep",
};

/** Fails before the first step when a language can't be graded, because a missing compiler looks like a failed task. */
export async function assertToolchains(languages: readonly EvalLanguage[], dockerImage?: string): Promise<void> {
  const cwd = mkdtempSync(join(tmpdir(), "eval-probe-"));
  try {
    for (const language of languages) {
      const args = ["-c", TOOLCHAIN_PROBES[language]];
      const probe = await runWithKitTools({
        role: "probe",
        cwd,
        languages: [],
        timeoutMs: 300_000,
        program: "sh",
        args,
        dockerImage,
      });
      if (probe.exitCode !== 0) {
        const where = dockerImage === undefined ? "this machine" : `image ${dockerImage}`;
        const reason = probe.spawnError ?? (probe.stderr.trim() || "a tool is missing");
        throw new Error(`${where} can't run the ${language} chains: ${reason} (probe: ${TOOLCHAIN_PROBES[language]})`);
      }
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

const languagesOf = (bundles: readonly ChainBundle[]): EvalLanguage[] => [
  ...new Set(bundles.map((bundle) => bundle.chain.language)),
];

/**
 * Red-before-green verification of every hidden test suite across all 3 cumulative chained steps.
 * Step 2 builds on Step 1's solution and re-runs Steps 1+2 hidden tests.
 * Step 3 builds on Steps 1+2 solutions and re-runs Steps 1+2+3 hidden tests.
 * At each step, `knownBadFiles` MUST fail and `solutionFiles` MUST pass structured test verification.
 */
export async function verifyHiddenSuites(
  bundles: readonly ChainBundle[],
  timeoutMs = GRADE_TIMEOUT_MS,
  dockerImage?: string,
): Promise<HiddenVerificationItem[]> {
  const results: HiddenVerificationItem[] = [];
  for (const bundle of bundles) {
    const errors = validateChainBundle(bundle);
    if (errors.length > 0) {
      throw new Error(`Invalid chain bundle ${bundle.chain.id}:\n${errors.join("\n")}`);
    }
    const baseDir = mkdtempSync(join(tmpdir(), `eval-verify-${bundle.chain.id}-`));
    try {
      materializeArmWorkspace(bundle.chain, "none", baseDir);

      for (let i = 0; i < 3; i += 1) {
        const stepNum = (i + 1) as 1 | 2 | 3;
        const cumulativeHidden = bundle.hidden.steps.slice(0, i + 1);
        const refStep = bundle.reference.steps[i]!;

        // 1. Test known-bad on top of prior reference solutions -> MUST FAIL (RED)
        const badDir = mkdtempSync(join(tmpdir(), `eval-bad-${bundle.chain.id}-s${String(stepNum)}-`));
        let badGrade: Awaited<ReturnType<typeof gradeWorkspaceInIsolation>>;
        try {
          materializeArmWorkspace(bundle.chain, "none", badDir);
          for (let prev = 0; prev < i; prev += 1) {
            applyFiles(badDir, bundle.reference.steps[prev]!.solutionFiles);
          }
          applyFiles(badDir, refStep.knownBadFiles);
          badGrade = await gradeWorkspaceInIsolation(badDir, cumulativeHidden, timeoutMs, dockerImage);
        } finally {
          rmSync(badDir, { recursive: true, force: true, maxRetries: 5 });
        }

        // 2. Apply reference solution onto the running chain workspace -> MUST PASS (GREEN)
        applyFiles(baseDir, refStep.solutionFiles);
        const goodGrade = await gradeWorkspaceInIsolation(baseDir, cumulativeHidden, timeoutMs, dockerImage);

        const knownBadFailed = !badGrade.passed;
        const solutionPassed = goodGrade.passed;
        const ok = knownBadFailed && solutionPassed;
        const details: string[] = [];
        if (!knownBadFailed) {
          details.push(`knownBad unexpectedly PASSED (${refStep.plantedBugDescription})`);
        }
        if (!solutionPassed) {
          details.push(`reference solution FAILED: ${goodGrade.output.slice(0, 500)}`);
        }
        results.push({
          chainId: bundle.chain.id,
          step: stepNum,
          knownBadFailed,
          solutionPassed,
          ok,
          detail: ok
            ? `RED(knownBad) -> GREEN(solution, ${String(goodGrade.passedTests.length)} tests)`
            : details.join("; "),
        });
      }
    } finally {
      rmSync(baseDir, { recursive: true, force: true, maxRetries: 5 });
    }
  }
  return results;
}

/** Runs `./verify.sh` in a `checks` workspace, as an agent does. */
export async function runChecksArmVerify(
  workdir: string,
  language: EvalLanguage,
  dockerImage?: string,
): Promise<{ readonly status: number; readonly output: string }> {
  const run = await runWithKitTools({
    role: "checks",
    cwd: workdir,
    languages: [language],
    timeoutMs: 180_000,
    program: "./verify.sh",
    args: [],
    dockerImage,
  });
  const output = [run.stdout.trim(), run.stderr.trim(), run.spawnError ?? ""].filter(Boolean).join("\n");
  return { status: run.exitCode, output: output.slice(-4096) };
}

/**
 * Verifies that the `checks` arm runs real `coding-kit` static analyzers:
 *   - `verify.sh` MUST reject at least one planted `knownBad` step per chain (RED).
 *   - `verify.sh` MUST accept the reference `solution` at every step 1..3 (GREEN).
 */
export async function verifyChecksArm(
  bundles: readonly ChainBundle[],
  dockerImage?: string,
): Promise<ChecksArmVerificationItem[]> {
  const results: ChecksArmVerificationItem[] = [];
  for (const bundle of bundles) {
    const baseDir = mkdtempSync(join(tmpdir(), `eval-chk-${bundle.chain.id}-`));
    try {
      materializeArmWorkspace(bundle.chain, "checks", baseDir);
      let rejectedCount = 0;
      let solutionOk = true;
      const errors: string[] = [];

      for (let i = 0; i < 3; i += 1) {
        const stepNum = (i + 1) as 1 | 2 | 3;
        const refStep = bundle.reference.steps[i]!;

        // Check planted knownBad in a clean checks-arm copy.
        const badDir = mkdtempSync(join(tmpdir(), `eval-chk-bad-${bundle.chain.id}-s${String(stepNum)}-`));
        try {
          materializeArmWorkspace(bundle.chain, "checks", badDir);
          for (let prev = 0; prev < i; prev += 1) {
            applyFiles(badDir, bundle.reference.steps[prev]!.solutionFiles);
          }
          applyFiles(badDir, refStep.knownBadFiles);
          const badRun = await runChecksArmVerify(badDir, bundle.chain.language, dockerImage);
          if (badRun.status !== 0) rejectedCount += 1;
        } finally {
          rmSync(badDir, { recursive: true, force: true, maxRetries: 5 });
        }

        // Apply reference solution onto running checks workspace -> MUST PASS.
        applyFiles(baseDir, refStep.solutionFiles);
        const goodRun = await runChecksArmVerify(baseDir, bundle.chain.language, dockerImage);
        if (goodRun.status !== 0) {
          solutionOk = false;
          errors.push(`step ${String(stepNum)} solution failed verify.sh: ${goodRun.output.slice(0, 400)}`);
        }
      }

      const ok = solutionOk && rejectedCount > 0;
      if (rejectedCount === 0) errors.push("verify.sh rejected 0 of 3 planted knownBad steps");
      results.push({
        chainId: bundle.chain.id,
        language: bundle.chain.language,
        solutionPassedAllSteps: solutionOk,
        knownBadRejectedCount: rejectedCount,
        ok,
        detail: ok
          ? `verify.sh rejected ${String(rejectedCount)}/3 planted bugs and passed 3/3 reference solutions`
          : errors.join("; "),
      });
    } finally {
      rmSync(baseDir, { recursive: true, force: true, maxRetries: 5 });
    }
  }
  return results;
}

/** Checks a few chains at a time, and returns the results in the order of the chains. */
export async function verifyInParallel<T>(
  bundles: readonly ChainBundle[],
  verify: (bundle: ChainBundle) => Promise<readonly T[]>,
): Promise<T[]> {
  const results: (readonly T[])[] = [];
  const queue = [...bundles.entries()];
  const worker = async (): Promise<void> => {
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      const [index, bundle] = next;
      results[index] = await verify(bundle);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return results.flat();
}

/** Runs the 4-arm chained evaluation and returns every step's JSONL record. */
export async function runEvaluation(options: EvalRunOptions): Promise<StepRunRecord[]> {
  const limits = options.limits ?? DEFAULT_LIMITS;
  const runId = options.runId ?? randomUUID().slice(0, 8);
  const model = options.model ?? "default";
  const adapter = createAdapter(options.runner);
  const records: StepRunRecord[] = [];
  const isLiveCli = adapter.name === "claude" || adapter.name === "codex" || adapter.name === "gemini";
  if (isLiveCli && options.dockerImage !== undefined && options.dockerNetwork !== "bridge") {
    throw new Error(`${adapter.name} can't reach its API from a container without --docker-network=bridge`);
  }
  await assertToolchains(languagesOf(options.bundles), options.dockerImage);

  if (options.outPath !== undefined) {
    mkdirSync(dirname(options.outPath), { recursive: true });
  }

  for (const bundle of options.bundles) {
    const errors = validateChainBundle(bundle);
    if (errors.length > 0) {
      throw new Error(`Invalid chain bundle ${bundle.chain.id}:\n${errors.join("\n")}`);
    }

    for (const arm of options.arms) {
      const workdir = mkdtempSync(join(tmpdir(), `eval-run-${bundle.chain.id}-${arm}-`));
      let tracker: StepDiffTracker | undefined;
      try {
        materializeArmWorkspace(bundle.chain, arm, workdir);
        tracker = createStepDiffTracker(workdir);

        for (let i = 0; i < 3; i += 1) {
          const stepSpec = bundle.chain.steps[i]!;
          const stepStarted = Date.now();
          const agentRes = await adapter.run({
            workdir,
            prompt: buildStepPrompt(stepSpec.prompt, arm),
            arm,
            chainId: bundle.chain.id,
            step: stepSpec.step,
            language: bundle.chain.language,
            limits,
            model,
            reference: bundle.reference,
            ...(options.customCommand !== undefined ? { customCommand: options.customCommand } : {}),
            ...(options.dockerImage !== undefined ? { dockerImage: options.dockerImage } : {}),
            ...(options.dockerNetwork !== undefined ? { dockerNetwork: options.dockerNetwork } : {}),
          });

          let diff: DiffStats | undefined;
          let diffError: string | undefined;
          try {
            diff = tracker.captureStepDiff();
          } catch (error) {
            // For example a file the agent made unreadable. The size of a change decides nothing, so the run goes on.
            diffError = String(error);
          }

          const grade =
            agentRes.infraError === undefined
              ? await gradeWorkspaceInIsolation(
                  workdir,
                  bundle.hidden.steps.slice(0, i + 1),
                  GRADE_TIMEOUT_MS,
                  options.dockerImage,
                )
              : undefined;
          const infraError = agentRes.infraError ?? grade?.infraError;
          const timedOut = agentRes.timedOut || grade?.timedOut === true;
          const error =
            infraError ?? (agentRes.timedOut ? "agent timed out" : timedOut ? "grader timed out" : undefined);

          const record: StepRunRecord = {
            runId,
            timestamp: new Date().toISOString(),
            runner: adapter.name,
            model,
            chainId: bundle.chain.id,
            language: bundle.chain.language,
            step: stepSpec.step,
            arm,
            limits,
            passed: infraError === undefined && !agentRes.timedOut && grade?.passed === true,
            exitCode: grade?.exitCode ?? agentRes.exitCode,
            timedOut,
            wallTimeMs: Date.now() - stepStarted,
            agentWallTimeMs: agentRes.wallTimeMs,
            gradeWallTimeMs: grade?.wallTimeMs ?? 0,
            turns: agentRes.turns,
            inputTokens: agentRes.inputTokens,
            cacheReadTokens: agentRes.cacheReadTokens,
            cacheCreationTokens: agentRes.cacheCreationTokens,
            outputTokens: agentRes.outputTokens,
            totalTokens: agentRes.totalTokens,
            costUsd: agentRes.costUsd,
            toolCalls: agentRes.toolCalls,
            diffLinesAdded: diff?.linesAdded ?? null,
            diffLinesRemoved: diff?.linesRemoved ?? null,
            changedFiles: diff?.changedFiles ?? [],
            verifyScriptRuns: agentRes.verifyScriptRuns,
            hiddenTestSummary: grade?.output.split("\n").slice(-6).join(" | ") ?? "skipped due to infra error",
            ...(diffError !== undefined ? { diffError } : {}),
            ...(infraError !== undefined ? { infraError } : {}),
            ...(error !== undefined ? { error } : {}),
          };
          records.push(record);
          if (options.outPath !== undefined) {
            appendFileSync(options.outPath, `${JSON.stringify(record)}\n`);
          }
          // The next steps build on this one, so the chain ends here and is left out of the statistics.
          if (infraError !== undefined) break;
        }
      } finally {
        tracker?.dispose();
        rmSync(workdir, { recursive: true, force: true, maxRetries: 5 });
      }
    }
  }
  return records;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      "verify-hidden": { type: "boolean", default: false },
      "verify-checks": { type: "boolean", default: false },
      arms: { type: "string", default: ARMS.join(",") },
      chains: { type: "string" },
      lang: { type: "string" },
      runner: { type: "string", default: "mock-solution" },
      model: { type: "string", default: "default" },
      cmd: { type: "string" },
      "docker-image": { type: "string" },
      "docker-network": { type: "string", default: "none" },
      out: { type: "string" },
      timeout: { type: "string", default: String(DEFAULT_LIMITS.timeoutSec) },
      "max-turns": { type: "string", default: String(DEFAULT_LIMITS.maxTurns) },
      "max-cost": { type: "string", default: String(DEFAULT_LIMITS.maxCostUsd) },
    },
  });

  let bundles = loadChainBundles();
  if (values.chains !== undefined) {
    const wanted = new Set(
      values.chains
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    );
    bundles = bundles.filter((b) => wanted.has(b.chain.id));
  }
  if (values.lang !== undefined) {
    const langs = new Set(
      values.lang
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    );
    for (const l of langs) {
      if (!EVAL_LANGUAGES.includes(l as EvalLanguage)) {
        throw new Error(`Unknown language "${l}" (available: ${EVAL_LANGUAGES.join(", ")})`);
      }
    }
    bundles = bundles.filter((b) => langs.has(b.chain.language));
  }
  if (bundles.length === 0) {
    throw new Error("No chains matched the selected filters");
  }

  const dockerImage = values["docker-image"];
  if (values["verify-hidden"] || values["verify-checks"]) {
    await assertToolchains(languagesOf(bundles), dockerImage);
  }

  if (values["verify-hidden"]) {
    const results = await verifyInParallel(
      bundles,
      async (bundle) => await verifyHiddenSuites([bundle], GRADE_TIMEOUT_MS, dockerImage),
    );
    let failures = 0;
    for (const item of results) {
      const tag = item.ok ? "ok  " : "FAIL";
      console.log(`${tag} ${item.chainId} step ${String(item.step)}: ${item.detail}`);
      if (!item.ok) failures += 1;
    }
    console.log(
      `\nverified ${String(results.length)} chained steps (${String(bundles.length)} chains): ${String(results.length - failures)} ok, ${String(failures)} failed`,
    );
    if (failures > 0) process.exitCode = 1;
    return;
  }

  if (values["verify-checks"]) {
    const results = await verifyInParallel(bundles, async (bundle) => await verifyChecksArm([bundle], dockerImage));
    let failures = 0;
    for (const item of results) {
      const tag = item.ok ? "ok  " : "FAIL";
      console.log(`${tag} ${item.chainId} (${item.language}): ${item.detail}`);
      if (!item.ok) failures += 1;
    }
    console.log(
      `\nverified checks arm on ${String(results.length)} chains: ${String(results.length - failures)} ok, ${String(failures)} failed`,
    );
    if (failures > 0) process.exitCode = 1;
    return;
  }

  const arms = values.arms
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean) as Arm[];
  for (const arm of arms) {
    if (!ARMS.includes(arm)) {
      throw new Error(`Unknown arm "${arm}" (available: ${ARMS.join(", ")})`);
    }
  }

  const timeoutSec = Number(values.timeout);
  const maxTurns = Number(values["max-turns"]);
  const maxCostUsd = Number(values["max-cost"]);
  if (!Number.isFinite(timeoutSec) || timeoutSec <= 0) throw new Error(`Invalid --timeout "${values.timeout}"`);
  if (!Number.isFinite(maxTurns) || maxTurns <= 0) throw new Error(`Invalid --max-turns "${values["max-turns"]}"`);
  if (!Number.isFinite(maxCostUsd) || maxCostUsd <= 0) throw new Error(`Invalid --max-cost "${values["max-cost"]}"`);

  const dockerNetwork = values["docker-network"];
  if (dockerNetwork !== "none" && dockerNetwork !== "bridge") {
    throw new Error(`Invalid --docker-network "${dockerNetwork}" (expected "none" or "bridge")`);
  }

  const limits: RunLimits = {
    ...DEFAULT_LIMITS,
    timeoutSec,
    maxTurns,
    maxCostUsd,
  };

  const records = await runEvaluation({
    bundles,
    arms,
    runner: values.runner as RunnerKind,
    model: values.model,
    limits,
    ...(values.cmd !== undefined ? { customCommand: values.cmd } : {}),
    ...(dockerImage !== undefined ? { dockerImage, dockerNetwork } : {}),
    ...(values.out !== undefined ? { outPath: values.out } : {}),
  });

  const infraErrors = records.filter((r) => r.infraError !== undefined);
  for (const arm of arms) {
    const armRecs = records.filter((r) => r.arm === arm && r.infraError === undefined);
    const armInfra = records.filter((r) => r.arm === arm && r.infraError !== undefined).length;
    const passed = armRecs.filter((r) => r.passed).length;
    const suffix = armInfra > 0 ? ` (${String(armInfra)} infra error(s))` : "";
    console.log(`${arm.padEnd(7)} ${String(passed)}/${String(armRecs.length)} valid steps passed${suffix}`);
  }
  if (infraErrors.length > 0) {
    console.error(`\naborted ${String(infraErrors.length)} run(s) due to runner infrastructure errors:`);
    for (const r of infraErrors.slice(0, 5)) {
      console.error(`  - ${r.chainId} (${r.arm} step ${String(r.step)}): ${r.infraError ?? "unknown"}`);
    }
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  await main();
}
