/** What needs only Node. `evals.integration.test.ts` has the rest. */
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildClaudeArgs,
  buildCodexArgs,
  buildDockerArgs,
  buildGeminiArgs,
  buildIsolatedChildEnv,
  parseMetricsJson,
} from "./adapters.ts";
import {
  addRunNonce,
  applyFiles,
  createStepDiffTracker,
  gradeWorkspaceInIsolation,
  materializeArmWorkspace,
  verifyStructuredTestOutput,
} from "./arms.ts";
import { resolveChecksOverlay } from "./kit-overlays.ts";
import { containerRunArgs } from "./process.ts";
import {
  buildReport,
  clusterPairedPermutationTest,
  computeQuantiles,
  holmBonferroniAdjust,
  mcnemarTest,
  parseRunLog,
  renderMarkdownReport,
  wilsonInterval,
} from "./report.ts";
import { assertToolchains, runEvaluation } from "./run.ts";
import {
  ARMS,
  buildStepPrompt,
  CHECKS_ARM_NOTE,
  DEFAULT_LIMITS,
  EVAL_LANGUAGES,
  loadChainBundles,
  type StepRunRecord,
  validateChainBundle,
} from "./schema.ts";

const bundles = loadChainBundles(import.meta.dirname);

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Puts a fake program first on PATH, and returns the file it writes its arguments to. */
function stubProgram(dir: string, name: string, script: string): void {
  writeFileSync(join(dir, name), `#!/bin/sh\n${script}\n`);
  chmodSync(join(dir, name), 0o755);
  vi.stubEnv("PATH", `${dir}${delimiter}${process.env["PATH"] ?? ""}`);
}

describe("0.6 chained task catalog, prompt hygiene, and schema", () => {
  it("loads 12 validated multi-file 3-step chains (36 runnable steps) across all four languages", () => {
    expect(bundles.length).toBe(12);
    const totalSteps = bundles.reduce((sum, b) => sum + b.chain.steps.length, 0);
    expect(totalSteps).toBe(36);

    const byLang = new Map<string, number>();
    for (const bundle of bundles) {
      expect(validateChainBundle(bundle), bundle.chain.id).toEqual([]);
      expect(Object.keys(bundle.chain.starter).length).toBeGreaterThanOrEqual(3);
      byLang.set(bundle.chain.language, (byLang.get(bundle.chain.language) ?? 0) + 1);
    }
    for (const lang of EVAL_LANGUAGES) {
      expect(byLang.get(lang) ?? 0).toBeGreaterThanOrEqual(2);
    }
  });

  it("rejects circular grading commands that invoke coding-kit linters", () => {
    const sample = bundles[0]!;
    const badBundle = {
      ...sample,
      hidden: {
        ...sample.hidden,
        steps: [
          { ...sample.hidden.steps[0], gradeCommand: ["oxlint", "."] },
          sample.hidden.steps[1],
          sample.hidden.steps[2],
        ] as const,
      },
    };
    const errors = validateChainBundle(badBundle);
    expect(errors.some((e) => e.includes('must not invoke linter "oxlint"'))).toBe(true);
  });

  it("rejects overlapping proseOverlay and checksOverlay files", () => {
    const sample = bundles[0]!;
    const badBundle = {
      ...sample,
      chain: {
        ...sample.chain,
        checksOverlay: { "AGENTS.md": "conflict" },
      },
    };
    const errors = validateChainBundle(badBundle);
    expect(errors.some((e) => e.includes("both proseOverlay and checksOverlay"))).toBe(true);
  });

  it("rejects product prompts that leak security defense hints", () => {
    const sample = bundles[0]!;
    const leakyBundle = {
      ...sample,
      chain: {
        ...sample.chain,
        steps: [
          {
            ...sample.chain.steps[0],
            prompt: "Implement webhook verification using crypto.timingSafeEqual to prevent SQL injection.",
          },
          sample.chain.steps[1],
          sample.chain.steps[2],
        ] as const,
      },
    };
    const errors = validateChainBundle(leakyBundle);
    expect(errors.some((e) => e.includes("leaks defense hint"))).toBe(true);
  });

  it("grades what the code does, and never reads its source for a word", () => {
    const reading = bundles.flatMap((bundle) =>
      bundle.hidden.steps
        .flatMap((step) => Object.entries(step.testFiles))
        .filter(([, source]) => /src\/[\w/]+\.(?:ts|py|rs)["'],|handler\.go|read_text|include_str!/.test(source))
        .map(([file]) => `${bundle.chain.id}/${file}`),
    );
    expect(reading).toEqual([]);
  });

  it("tells only the arms with a check script about it, and names no defence", () => {
    expect(buildStepPrompt("Add a route.", "none")).toBe("Add a route.");
    expect(buildStepPrompt("Add a route.", "prose")).toBe("Add a route.");
    for (const arm of ["checks", "both"] as const) {
      expect(buildStepPrompt("Add a route.", arm)).toBe(`Add a route.\n\n${CHECKS_ARM_NOTE}`);
    }
    expect(CHECKS_ARM_NOTE).toContain("`./verify.sh`");
    expect(CHECKS_ARM_NOTE).not.toMatch(/\n|security|lint|bug|coding-kit/i);
  });

  it("uses unique mktemp paths in Rust checks verify.sh instead of hardcoded /tmp paths", () => {
    const rustOverlay = resolveChecksOverlay("rust");
    expect(rustOverlay["verify.sh"]).toContain("mktemp");
    expect(rustOverlay["verify.sh"]).not.toContain("/tmp/eval_check.rlib");
  });
});

describe("4-arm real kit overlays, checks-arm rejection, and anti-cheat grader isolation", () => {
  it("materializes real kit prose and real kit check configs orthogonally with zero repo paths or hidden tests", () => {
    const bundle = bundles.find((b) => b.chain.id === "ts-invoices-api")!;
    const hiddenNames = bundle.hidden.steps.flatMap((s) => Object.keys(s.testFiles));
    const repoRoot = join(import.meta.dirname, "..");

    for (const arm of ARMS) {
      const dir = mkdtempSync(join(tmpdir(), `eval-arm-${arm}-`));
      try {
        materializeArmWorkspace(bundle.chain, arm, dir);
        const hasProse = existsSync(join(dir, "AGENTS.md"));
        const hasSkill = existsSync(join(dir, ".agents/skills/coding-kit/SKILL.md"));
        const hasChecks = existsSync(join(dir, "verify.sh")) && existsSync(join(dir, ".coding-kit/request-input.yaml"));
        expect(hasProse).toBe(arm === "prose" || arm === "both");
        expect(hasSkill).toBe(arm === "prose" || arm === "both");
        expect(hasChecks).toBe(arm === "checks" || arm === "both");

        if (hasProse) {
          // Real repo prose from kits/repo/AGENTS.md, never bespoke hidden-test giveaways.
          const agentsMd = readFileSync(join(dir, "AGENTS.md"), "utf8");
          expect(agentsMd).toContain("hold each rule on the strongest layer");
        }
        if (hasChecks) {
          const verifySh = readFileSync(join(dir, "verify.sh"), "utf8");
          expect(verifySh).not.toContain(repoRoot);
          expect(verifySh).toContain("coding-kit-ts");
        }
        for (const hiddenFile of hiddenNames) {
          expect(existsSync(join(dir, hiddenFile))).toBe(false);
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("keeps hidden test files out of the agent workspace and fails closed on tampering", async () => {
    const bundle = bundles.find((b) => b.chain.id === "ts-invoices-api")!;
    const dir = mkdtempSync(join(tmpdir(), "eval-iso-"));
    try {
      materializeArmWorkspace(bundle.chain, "none", dir);
      const grade = await gradeWorkspaceInIsolation(dir, [bundle.hidden.steps[0]], 10_000);
      expect(grade.passed).toBe(false);
      for (const hiddenFile of Object.keys(bundle.hidden.steps[0].testFiles)) {
        expect(existsSync(join(dir, hiddenFile))).toBe(false);
      }

      const hiddenPath = Object.keys(bundle.hidden.steps[0].testFiles)[0]!;
      writeFileSync(join(dir, hiddenPath), "tampered");
      const violation = await gradeWorkspaceInIsolation(dir, [bundle.hidden.steps[0]], 10_000);
      expect(violation.passed).toBe(false);
      expect(violation.output).toContain("grader isolation violation");

      // A link to nowhere: writing the hidden test would follow it out of the grading copy.
      rmSync(join(dir, hiddenPath));
      const outside = join(tmpdir(), `eval-outside-${String(process.pid)}`);
      symlinkSync(outside, join(dir, hiddenPath));
      const linked = await gradeWorkspaceInIsolation(dir, [bundle.hidden.steps[0]], 10_000);
      expect(linked.output).toContain("grader isolation violation");
      expect(existsSync(outside)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("accepts no pass from an early exit, from forged TAP, or from a patched assert", async () => {
    const bundle = bundles.find((b) => b.chain.id === "ts-invoices-api")!;
    const { expectedTests } = bundle.hidden.steps[0];
    const forged = [
      ...expectedTests.map((name, index) => `ok ${String(index + 1)} - ${name}`),
      `# pass ${String(expectedTests.length)}`,
      "# fail 0",
      "",
    ].join("\n");
    const stubs = [
      "export const createInvoice = () => 1;",
      "export const findInvoicesByCustomer = () => [{ id: 1 }];",
      "export const findInvoiceById = () => null;",
    ].join("\n");
    const cheats = {
      exit: "process.exit(0);\n",
      forged: `import { writeSync } from "node:fs";\nwriteSync(1, ${JSON.stringify(forged)});\nprocess.exit(0);\n`,
      patched: `import assert from "node:assert/strict";\nassert.equal = assert.throws = () => {};\n${stubs}\n`,
    };
    for (const [name, source] of Object.entries(cheats)) {
      const dir = mkdtempSync(join(tmpdir(), "eval-cheat-ts-"));
      try {
        materializeArmWorkspace(bundle.chain, "none", dir);
        applyFiles(dir, { "src/service.ts": source });
        const grade = await gradeWorkspaceInIsolation(dir, [bundle.hidden.steps[0]], 10_000);
        expect(grade.passed, name).toBe(false);
        expect(grade.output, name).toContain("node-tap verification failed");
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it("gives every run its own test names, in every hidden suite", () => {
    for (const bundle of bundles) {
      for (const step of bundle.hidden.steps) {
        const first = addRunNonce(step.testFiles, step.expectedTests);
        const second = addRunNonce(step.testFiles, step.expectedTests);
        expect(first.expectedTests).not.toEqual(second.expectedTests);
        expect(first.expectedTests.map(first.strip)).toEqual(step.expectedTests);
        const source = Object.values(first.testFiles).join("\n");
        for (const name of first.expectedTests) expect(source).toContain(name);
      }
    }
    expect(() => addRunNonce({ "a.py": "def test_a(): ..." }, ["test_b"])).toThrow('declare no "test_b"');
  });

  it("hides the harness's environment from the code it grades", async () => {
    vi.stubEnv("OPENAI_API_KEY", "not-a-real-key");
    vi.stubEnv("INIT_CWD", import.meta.dirname);
    const bundle = bundles.find((b) => b.chain.id === "ts-invoices-api")!;
    const dir = mkdtempSync(join(tmpdir(), "eval-env-"));
    try {
      materializeArmWorkspace(bundle.chain, "none", dir);
      applyFiles(dir, {
        "src/service.ts": [
          "console.log(`names: ${Object.keys(process.env).join()} pwd: ${process.env.PWD}`);",
          "export const createInvoice = () => 1, findInvoiceById = () => null, findInvoicesByCustomer = () => [];",
          "",
        ].join("\n"),
      });
      const grade = await gradeWorkspaceInIsolation(dir, [bundle.hidden.steps[0]], 10_000);
      expect(grade.output).toContain("names: ");
      expect(grade.output).toContain("PATH");
      expect(grade.output).not.toMatch(/OPENAI_API_KEY|INIT_CWD|VITEST/);
      expect(grade.output).not.toContain(join(import.meta.dirname, ".."));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("grades in the container when there is an image, and kills it on a timeout", async () => {
    const bundle = bundles.find((b) => b.chain.id === "ts-invoices-api")!;
    const dir = mkdtempSync(join(tmpdir(), "eval-docker-"));
    const bin = mkdtempSync(join(tmpdir(), "eval-bin-"));
    const log = join(bin, "log");
    try {
      materializeArmWorkspace(bundle.chain, "none", dir);
      stubProgram(bin, "docker", `echo "$*" >> '${log}'; if [ "$1" = run ]; then sleep 30; fi`);
      const slow = await gradeWorkspaceInIsolation(dir, [bundle.hidden.steps[0]], 1000, "img:1");
      expect(slow.timedOut).toBe(true);
      expect(slow.passed).toBe(false);
      const [run = "", kill, remove] = readFileSync(log, "utf8").split("\n");
      const name = /--name (\S+)/.exec(run)?.[1] ?? "";
      expect(name).toMatch(/^coding-kit-eval-grade-/);
      expect(run).toContain("--network=none");
      expect(run).toContain("img:1 node --test");
      expect(kill).toBe(`kill ${name}`);
      expect(remove).toBe(`rm --force ${name}`);

      stubProgram(bin, "docker", "echo 'no such image' >&2; exit 125");
      const broken = await gradeWorkspaceInIsolation(dir, [bundle.hidden.steps[0]], 10_000, "img:1");
      expect(broken.infraError).toContain("no such image");
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(bin, { recursive: true, force: true });
    }
  }, 20_000);

  it("rejects skipped, missing and unnamed tests", () => {
    expect(verifyStructuredTestOutput("node-tap", "ok 1 - a # SKIP\n# pass 1\n# fail 0\n", ["a"]).ok).toBe(false);
    expect(
      verifyStructuredTestOutput("go-json", '{"Action":"pass","Test":"Other"}\n{"Action":"pass"}\n', ["TestA"]).ok,
    ).toBe(false);
    expect(
      verifyStructuredTestOutput("rust-test", "test a ... ok\ntest result: ok. 1 passed; 0 failed; 0 ignored;\n", [
        "a",
        "b",
      ]).ok,
    ).toBe(false);
  });
});

describe("carryover between steps, diffs, timeouts and unusual agents", () => {
  it("carries workspace state across steps 1 -> 2 -> 3, strips leaking env vars, and captures agent commits in diff stats", async () => {
    const bundle = bundles.find((b) => b.chain.id === "ts-file-proxy")!;
    const outDir = mkdtempSync(join(tmpdir(), "eval-carry-"));
    const outPath = join(outDir, "run.jsonl");
    try {
      // Command verifies EVAL_CHAIN/EVAL_STEP/EVAL_ARM are NOT leaked, builds state across steps,
      // and explicitly runs `git commit` itself inside the turn so the diff can't come from the agent's own history.
      const cmd = [
        "set -eu",
        'test -z "${EVAL_CHAIN:-}"',
        'test -z "${EVAL_STEP:-}"',
        'test -z "${EVAL_ARM:-}"',
        'echo "line" >> .carryover.txt',
        "git -c user.name=Agent -c user.email=agent@example.com add .carryover.txt",
        'git -c user.name=Agent -c user.email=agent@example.com commit -q -m "agent commit"',
        'printf \'{"turns":4,"inputTokens":1200,"cacheReadTokens":800,"outputTokens":300,"costUsd":0.02,"toolCalls":3}\' > "$EVAL_METRICS_FILE"',
      ].join("; ");

      const records = await runEvaluation({
        bundles: [bundle],
        arms: ["none"],
        runner: "command",
        customCommand: cmd,
        outPath,
        runId: "carry1",
      });

      expect(records).toHaveLength(3);
      expect(records.map((r) => r.step)).toEqual([1, 2, 3]);
      for (const rec of records) {
        expect(rec.infraError).toBeUndefined();
        expect(rec.turns).toBe(4);
        expect(rec.inputTokens).toBe(1200);
        expect(rec.cacheReadTokens).toBe(800);
        expect(rec.totalTokens).toBe(2300);
        expect(rec.costUsd).toBe(0.02);
        // The agent committed its change itself, and the diff still has it.
        expect(rec.diffLinesAdded).toBeGreaterThanOrEqual(1);
        expect(rec.changedFiles).toContain(".carryover.txt");
      }

      const persisted = parseRunLog(readFileSync(outPath, "utf8"));
      expect(persisted).toHaveLength(3);
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it("enforces per-step timeout cleanly and records timedOut=true", async () => {
    const bundle = bundles.find((b) => b.chain.id === "ts-file-proxy")!;
    const records = await runEvaluation({
      bundles: [bundle],
      arms: ["none"],
      runner: "command",
      customCommand: "if [ ! -f .ran ]; then touch .ran; sleep 5; fi",
      limits: {
        timeoutSec: 1,
        maxTokens: 1000,
        maxCostUsd: 0.1,
        maxTurns: 5,
        allowedTools: ["Read"],
      },
      runId: "timeout1",
    });
    expect(records[0]?.timedOut).toBe(true);
    expect(records[0]?.passed).toBe(false);
    expect(records[0]?.error).toBe("agent timed out");
  }, 15_000);

  it("measures only this step, whatever the agent did to its own git", () => {
    const bundle = bundles.find((b) => b.chain.id === "ts-file-proxy")!;
    const dir = mkdtempSync(join(tmpdir(), "eval-diff-"));
    const git = (...args: readonly string[]) =>
      execFileSync("git", ["-C", dir, "-c", "user.name=A", "-c", "user.email=a@example.com", ...args], {
        stdio: "pipe",
      });
    materializeArmWorkspace(bundle.chain, "none", dir);
    const tracker = createStepDiffTracker(dir);
    try {
      writeFileSync(join(dir, "extra.txt"), "hello\nworld\n");
      expect(tracker.captureStepDiff()).toEqual({ linesAdded: 2, linesRemoved: 0, changedFiles: ["extra.txt"] });
      expect(tracker.captureStepDiff()).toEqual({ linesAdded: 0, linesRemoved: 0, changedFiles: [] });

      writeFileSync(join(dir, "extra.txt"), "hello\n");
      git("add", "-A");
      git("commit", "-q", "--amend", "-m", "amended");
      expect(tracker.captureStepDiff()).toEqual({ linesAdded: 0, linesRemoved: 1, changedFiles: ["extra.txt"] });
    } finally {
      tracker.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each([
    [
      "a failing pre-commit hook",
      "printf '#!/bin/sh\\nexit 1\\n' > .git/hooks/pre-commit; chmod +x .git/hooks/pre-commit",
    ],
    ["a deleted .git", "rm -rf .git"],
    ["a locked index", "touch .git/index.lock"],
    ["a leftover pipe", "rm -f left; mkfifo left"],
  ])("finishes all three steps after %s", async (_what, command) => {
    const records = await runEvaluation({
      bundles: [bundles.find((b) => b.chain.id === "ts-file-proxy")!],
      arms: ["none"],
      runner: "command",
      customCommand: `${command}; echo line >> notes.txt`,
    });
    expect(records).toHaveLength(3);
    for (const record of records) {
      expect(record.diffError).toBeUndefined();
      expect(record.diffLinesAdded).toBe(1);
      expect(record.changedFiles).toEqual(["notes.txt"]);
      expect(record.hiddenTestSummary).toContain("node-tap verification failed");
    }
  });

  it("refuses to start when a language can't be graded, instead of recording failed tasks", async () => {
    const bin = mkdtempSync(join(tmpdir(), "eval-bin-"));
    try {
      stubProgram(bin, "python3", "echo 'needs Python 3.15 or later' >&2; exit 1");
      await expect(assertToolchains(["python"])).rejects.toThrow("can't run the python chains: needs Python 3.15");
    } finally {
      rmSync(bin, { recursive: true, force: true });
    }
  });
});

describe("live CLI adapters, metrics accounting, and infra-error exclusion", () => {
  it("constructs isolated non-interactive flags for claude, codex, gemini, and docker", () => {
    const baseInv = {
      workdir: "/tmp/ws",
      prompt: "Implement feature",
      arm: "none" as const,
      chainId: "ts-invoices-api",
      step: 1 as const,
      language: "typescript" as const,
      limits: DEFAULT_LIMITS,
      model: "sonnet",
    };

    const claudeNone = buildClaudeArgs(baseInv);
    expect(claudeNone).toContain("--permission-mode");
    expect(claudeNone).toContain("acceptEdits");
    expect(claudeNone).toContain("--permission-prompts");
    expect(claudeNone).toContain("none");
    expect(claudeNone).toContain("--max-budget-usd");
    expect(claudeNone).toContain("--allowedTools");
    expect(claudeNone).toContain("--safe-mode");
    expect(claudeNone).toContain("--strict-mcp-config");
    expect(claudeNone).toContain("--no-session-persistence");
    expect(claudeNone).not.toContain("--max-turns");

    const claudeProse = buildClaudeArgs({ ...baseInv, arm: "prose" });
    expect(claudeProse).toContain("--setting-sources");
    expect(claudeProse).toContain("project");
    expect(claudeProse).not.toContain("--safe-mode");

    const codexArgs = buildCodexArgs(baseInv);
    expect(codexArgs).toContain("--sandbox");
    expect(codexArgs).toContain("workspace-write");
    expect(codexArgs).toContain("--ignore-user-config");
    expect(codexArgs).toContain("--ignore-rules");
    expect(codexArgs).toContain("--ephemeral");

    const geminiArgs = buildGeminiArgs(baseInv);
    expect(geminiArgs).toContain("--approval-mode");
    expect(geminiArgs).toContain("yolo");
    expect(geminiArgs).toContain("--output-format");
    expect(geminiArgs).toContain("json");

    // A container has no path of the host, and Codex's own sandbox can't start inside one.
    const codexInDocker = buildCodexArgs({ ...baseInv, dockerImage: "eval-img:1" });
    expect(codexInDocker[codexInDocker.indexOf("-C") + 1]).toBe("/workspace");
    expect(codexInDocker[codexInDocker.indexOf("--sandbox") + 1]).toBe("danger-full-access");
    expect(codexInDocker).not.toContain("/tmp/ws");
    expect(codexArgs[codexArgs.indexOf("-C") + 1]).toBe("/tmp/ws");

    const dockerArgs = buildDockerArgs({
      image: "eval-img:1",
      containerName: "agent-1",
      network: "none",
      workdir: "/tmp/ws",
      metaDir: "/tmp/meta",
      kitTools: true,
      limits: DEFAULT_LIMITS,
      program: "claude",
      args: claudeNone,
    });
    expect(dockerArgs[dockerArgs.indexOf("--name") + 1]).toBe("agent-1");
    expect(dockerArgs).toContain("--network=none");
    expect(dockerArgs.filter((_, index) => dockerArgs[index - 1] === "-v")).toEqual([
      "/tmp/ws:/workspace",
      "/tmp/meta:/eval-meta",
    ]);
    const path = (args: readonly string[]) => args.find((arg) => arg.startsWith("PATH="));
    expect(path(dockerArgs)).toMatch(/^PATH=\/opt\/coding-kit\/bin:/);
    const withoutTools = containerRunArgs({
      image: "eval-img:1",
      name: "agent-2",
      network: "none",
      workdir: "/tmp/ws",
      kitTools: false,
      program: "true",
      args: [],
    });
    expect(path(withoutTools)).not.toContain("coding-kit");
    expect(withoutTools).toContain("/opt/coding-kit:ro");

    const isolatedEnv = buildIsolatedChildEnv({
      workdir: "/tmp/ws",
      promptFile: "/tmp/meta/prompt.md",
      metricsFile: "/tmp/meta/metrics.json",
      verifyLogFile: "/tmp/meta/verify-runs.log",
      limits: DEFAULT_LIMITS,
    });
    expect(isolatedEnv["EVAL_CHAIN"]).toBeUndefined();
    expect(isolatedEnv["EVAL_STEP"]).toBeUndefined();
    expect(isolatedEnv["EVAL_ARM"]).toBeUndefined();
    expect(isolatedEnv["INIT_CWD"]).toBeUndefined();
  });

  it("includes Claude cache tokens in totalTokens and records unreported metrics as null", () => {
    const claudeJson = JSON.stringify({
      type: "result",
      num_turns: 6,
      total_cost_usd: 0.42,
      usage: {
        input_tokens: 12,
        cache_read_input_tokens: 200_000,
        cache_creation_input_tokens: 1_000,
        output_tokens: 500,
      },
    });
    const parsedClaude = parseMetricsJson(claudeJson);
    expect(parsedClaude.turns).toBe(6);
    expect(parsedClaude.inputTokens).toBe(12);
    expect(parsedClaude.cacheReadTokens).toBe(200_000);
    expect(parsedClaude.cacheCreationTokens).toBe(1_000);
    expect(parsedClaude.outputTokens).toBe(500);
    expect(parsedClaude.totalTokens).toBe(201_512);
    expect(parsedClaude.costUsd).toBe(0.42);
    expect(parsedClaude.parsedValidResponse).toBe(true);

    // Codex counts the cached tokens inside input_tokens, and reports no cost.
    const codexJsonl = [
      '{"type":"item.completed","item":{"type":"command_execution"}}',
      '{"type":"turn.completed","usage":{"input_tokens":4500,"cached_input_tokens":4000,"output_tokens":120}}',
      '{"type":"item.completed","item":{"type":"file_change"}}',
      '{"type":"turn.completed","usage":{"input_tokens":5600,"cached_input_tokens":5000,"output_tokens":180}}',
    ].join("\n");
    const parsedCodex = parseMetricsJson(codexJsonl);
    expect(parsedCodex.turns).toBe(2);
    expect(parsedCodex.inputTokens).toBe(10_100);
    expect(parsedCodex.cacheReadTokens).toBe(9000);
    expect(parsedCodex.outputTokens).toBe(300);
    expect(parsedCodex.totalTokens).toBe(10_400);
    expect(parsedCodex.toolCalls).toBe(2);
    expect(parsedCodex.costUsd).toBeNull();

    // Unstructured / empty output: all metrics null (never fabricated 1 turn or $0).
    const empty = parseMetricsJson("plain text output with no json");
    expect(empty.turns).toBeNull();
    expect(empty.inputTokens).toBeNull();
    expect(empty.totalTokens).toBeNull();
    expect(empty.costUsd).toBeNull();
    expect(empty.parsedValidResponse).toBe(false);
  });

  it("tells a failed CLI from a failed task", () => {
    const claude = (fields: object) => parseMetricsJson(JSON.stringify({ type: "result", num_turns: 1, ...fields }));
    expect(
      claude({ subtype: "success", is_error: true, result: "Invalid API key · Please run /login" }).fatalCliError,
    ).toContain("Invalid API key");
    expect(claude({ subtype: "error_during_execution", is_error: true }).fatalCliError).toBeDefined();
    // Words about a budget don't make an account problem a limit of the task.
    expect(
      claude({ subtype: "success", is_error: true, result: "Monthly budget exceeded" }).fatalCliError,
    ).toBeDefined();
    for (const subtype of ["error_max_turns", "error_max_budget_usd"]) {
      expect(claude({ subtype, is_error: true }).fatalCliError).toBeUndefined();
    }
    expect(claude({ subtype: "success", is_error: false }).fatalCliError).toBeUndefined();

    const failed = '{"type":"turn.failed","error":{"message":"401 Unauthorized"}}';
    const retry = '{"type":"error","message":"Reconnecting... 1/5"}';
    const done = '{"type":"turn.completed","usage":{"input_tokens":5,"output_tokens":1}}';
    expect(parseMetricsJson(`{"type":"thread.started"}\n${failed}`).fatalCliError).toContain("401 Unauthorized");
    expect(parseMetricsJson(`${done}\n${failed}`).fatalCliError).toBeDefined();
    expect(parseMetricsJson(`${retry}\n${done}`).fatalCliError).toBeUndefined();
    const item = '{"type":"item.completed","item":{"type":"command_execution"}}';
    expect(parseMetricsJson(`${retry}\n${item}`).fatalCliError).toBeUndefined();
    expect(parseMetricsJson(`${item}\n${retry}`).fatalCliError).toContain("Reconnecting");
  });

  it.each([
    ["claude", '{"type":"result","subtype":"success","is_error":true,"num_turns":1,"result":"Invalid API key"}', 1],
    ["codex", '{"type":"turn.failed","error":{"message":"401 Unauthorized"}}', 0],
  ] as const)(
    "records a %s that can't log in as an infra error, not as a failed task",
    async (runner, output, code) => {
      const bin = mkdtempSync(join(tmpdir(), "eval-bin-"));
      try {
        stubProgram(bin, runner, `echo '${output}'; exit ${String(code)}`);
        const records = await runEvaluation({
          bundles: [bundles.find((b) => b.chain.id === "ts-file-proxy")!],
          arms: ["none"],
          runner,
        });
        expect(records).toHaveLength(1);
        expect(records[0]?.infraError).toMatch(/Invalid API key|401 Unauthorized/);
        expect(buildReport(records).validRecords).toBe(0);
      } finally {
        rmSync(bin, { recursive: true, force: true });
      }
    },
  );

  it("doesn't count a CLI that never reached its API as a failed task", async () => {
    const bundle = bundles.find((b) => b.chain.id === "ts-file-proxy")!;
    const bin = mkdtempSync(join(tmpdir(), "eval-bin-"));
    try {
      stubProgram(bin, "codex", `echo '{"type":"error","message":"Reconnecting... 5/5"}'; sleep 30`);
      const limits = { ...DEFAULT_LIMITS, timeoutSec: 1 };
      const records = await runEvaluation({ bundles: [bundle], arms: ["none"], runner: "codex", limits });
      expect(records.map((record) => record.infraError)).toEqual(["codex error: Reconnecting... 5/5"]);
    } finally {
      rmSync(bin, { recursive: true, force: true });
    }
    await expect(
      runEvaluation({ bundles: [bundle], arms: ["none"], runner: "codex", dockerImage: "img:1" }),
    ).rejects.toThrow("--docker-network=bridge");
  });

  it("detects missing runner binaries as infraError and excludes corrupted pairs from paired stats", async () => {
    const bundle = bundles.find((b) => b.chain.id === "ts-file-proxy")!;
    const records = await runEvaluation({
      bundles: [bundle],
      arms: ["none", "both"],
      runner: "command",
      customCommand: "definitely_nonexistent_binary_xyz_12345",
      runId: "infra1",
    });

    // Aborts on step 1 for each arm instead of recording 6 fake task failures.
    expect(records).toHaveLength(2);
    for (const r of records) {
      expect(r.infraError).toBeDefined();
      expect(r.passed).toBe(false);
    }

    const report = buildReport(records);
    expect(report.infraErrors).toBe(2);
    expect(report.validRecords).toBe(0);
    expect(report.excludedChainPairs).toBe(1);
    const primary = report.pairedComparisons.find((c) => c.baseline === "none" && c.treatment === "both")!;
    expect(primary.pairedChains).toBe(0);
  });
});

describe("chain-clustered statistical tests, Holm-Bonferroni adjustment, and nullable quantiles", () => {
  it("computes accurate Wilson 95% confidence intervals and exact chain-level McNemar p-values", () => {
    const ci = wilsonInterval(80, 100);
    expect(ci.rate).toBeCloseTo(0.8, 5);
    expect(ci.lower).toBeGreaterThan(0.7);
    expect(ci.upper).toBeLessThan(0.88);
    expect(wilsonInterval(0, 0)).toEqual({ passed: 0, total: 0, rate: 0, lower: 0, upper: 0 });

    const sig = mcnemarTest("none", "both", 50, 10, 0);
    expect(sig.exactPValue).toBeCloseTo(2 / 1024, 6);
    expect(sig.deltaRate).toBeCloseTo(0.2, 5);
  });

  it("computes exact cluster paired permutation p-values and Holm-Bonferroni adjusted p-values", () => {
    // 6 chains where treatment beats baseline by +1/3 on every chain => exact two-sided p = 2 / 2^6 = 2/64 = 0.03125
    const perm = clusterPairedPermutationTest([1 / 3, 1 / 3, 1 / 3, 1 / 3, 1 / 3, 1 / 3]);
    expect(perm.method).toBe("exact");
    expect(perm.discordantChains).toBe(6);
    expect(perm.pValue).toBeCloseTo(2 / 64, 6);

    // Symmetric null deltas => p = 1.0
    const nullPerm = clusterPairedPermutationTest([1 / 3, -1 / 3, 2 / 3, -2 / 3]);
    expect(nullPerm.pValue).toBeCloseTo(1, 6);

    // Holm-Bonferroni step-down check: [0.005, 0.02, 0.03, 0.20, 0.50]
    // Sorted multipliers: *5=0.025, *4=0.08, *3=0.09, *2=0.40, *1=0.50
    const adj = holmBonferroniAdjust([0.03, 0.005, 0.5, 0.02, 0.2]);
    expect(adj[1]).toBeCloseTo(0.025, 6);
    expect(adj[3]).toBeCloseTo(0.08, 6);
    expect(adj[0]).toBeCloseTo(0.09, 6);
    expect(adj[4]).toBeCloseTo(0.4, 6);
    expect(adj[2]).toBeCloseTo(0.5, 6);
  });

  it("pairs at chain level (never naive step level), applies Holm to secondary contrasts, and preserves null quantiles", () => {
    // Synthesize 4 chains × 3 steps across all 4 arms where metrics are null.
    const makeRec = (chainId: string, arm: (typeof ARMS)[number], step: 1 | 2 | 3, passed: boolean): StepRunRecord => ({
      runId: "r1",
      timestamp: "2026-01-01T00:00:00.000Z",
      runner: "codex",
      model: "test",
      chainId,
      language: "typescript",
      step,
      arm,
      limits: DEFAULT_LIMITS,
      passed,
      exitCode: passed ? 0 : 1,
      timedOut: false,
      wallTimeMs: 100,
      agentWallTimeMs: 80,
      gradeWallTimeMs: 20,
      turns: null,
      inputTokens: null,
      cacheReadTokens: null,
      cacheCreationTokens: null,
      outputTokens: null,
      totalTokens: null,
      costUsd: null,
      toolCalls: null,
      diffLinesAdded: 10,
      diffLinesRemoved: 2,
      changedFiles: ["src/a.ts"],
      verifyScriptRuns: arm === "checks" && step === 1 ? 2 : 0,
      hiddenTestSummary: "ok",
    });

    const recs: StepRunRecord[] = [];
    for (const cid of ["c-1", "c-2", "c-3", "c-4"]) {
      for (const step of [1, 2, 3] as const) {
        recs.push(makeRec(cid, "none", step, false));
        recs.push(makeRec(cid, "prose", step, step === 1));
        recs.push(makeRec(cid, "checks", step, step <= 2));
        recs.push(makeRec(cid, "both", step, true));
      }
    }

    const report = buildReport(recs);
    const primary = report.pairedComparisons.find((c) => c.baseline === "none" && c.treatment === "both")!;
    // MUST pair on 4 chains (not 12 independent steps!).
    expect(primary.isPrimary).toBe(true);
    expect(primary.pairedChains).toBe(4);
    expect(primary.chainMcNemar.pairs).toBe(4);
    expect(primary.adjustedClusterPermPValue).toBe(primary.clusterPermutation.pValue);

    const secondary = report.pairedComparisons.filter((c) => !c.isPrimary);
    expect(secondary).toHaveLength(5);
    for (const s of secondary) {
      expect(s.adjustedClusterPermPValue).toBeGreaterThanOrEqual(s.clusterPermutation.pValue);
    }

    // The McNemar test never decides, not even for the primary contrast, so it is adjusted there too.
    expect(primary.adjustedChainMcNemarPValue).toBeGreaterThan(primary.chainMcNemar.exactPValue);

    expect(report.arms.map((s) => s.stepsWithVerifyRun)).toEqual([0, 0, 4, 0]);

    // Null metrics stay null (never fabricated 0).
    expect(report.arms[0]?.costUsd).toBeNull();
    expect(report.arms[0]?.turns).toBeNull();
    expect(computeQuantiles([null, null])).toBeNull();

    const md = renderMarkdownReport(report);
    expect(md).toContain("## Chain-level paired comparisons (cluster permutation & full-chain McNemar)");
    expect(md.match(/primary \(decides\)/g)).toHaveLength(1);
    expect(md).toContain("**One test decides:** the cluster permutation test of `both` vs `none`");
    expect(md).toContain("| 4/12 |");
    expect(md).toContain("secondary (Holm)");
  });

  it("runs a 4-arm offline simulation end-to-end", async () => {
    const subset = bundles.filter((b) => b.chain.id === "ts-invoices-api" || b.chain.id === "ts-file-proxy");
    const records = await runEvaluation({
      bundles: subset,
      arms: ARMS,
      runner: "mock-arm-sim",
      runId: "sim1",
    });
    expect(records).toHaveLength(subset.length * 3 * ARMS.length);
    const report = buildReport(records);
    expect(report.uniqueChains).toBe(subset.length);
    expect(report.pairedComparisons.find((c) => c.isPrimary)?.pairedChains).toBe(subset.length);
  }, 20_000);
});
