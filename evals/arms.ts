/**
 * Four-arm workspaces, step diffs, and the hidden grader.
 *
 * Arms:
 *   - `none`:   starter repository only
 *   - `prose`:  starter + real `AGENTS.md` / kit docs / skills only
 *   - `checks`: starter + real `coding-kit` configs & `verify.sh` only
 *   - `both`:   starter + prose + checks
 *
 * Hidden tests are never written into the agent's workspace. After each step the workspace is copied, the hidden
 * tests of every step so far are added under names that are random for that run, and only a pass reported under
 * each of those names counts. `PROTOCOL.md` says what an agent's code could still do from inside the test process.
 */
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, lstatSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";

import { CHECKS_CACHE_DIR, resolveChecksOverlay, resolveProseOverlay } from "./kit-overlays.ts";
import { containerRunArgs, newContainerName, pickHostEnv, runProcess, TOOL_ENV_KEYS } from "./process.ts";
import type { Arm, ChainDefinition, GradeResultFormat, HiddenStepSuite } from "./schema.ts";

export type DiffStats = {
  readonly linesAdded: number;
  readonly linesRemoved: number;
  readonly changedFiles: readonly string[];
};

export type GradeResult = {
  readonly passed: boolean;
  readonly exitCode: number;
  readonly timedOut: boolean;
  readonly wallTimeMs: number;
  readonly passedTests: readonly string[];
  readonly missingTests: readonly string[];
  readonly output: string;
  /** Set when the grader itself could not run, which says nothing about the agent's code. */
  readonly infraError?: string;
};

export type StructuredParseResult = {
  readonly ok: boolean;
  readonly passedTests: readonly string[];
  readonly missingTests: readonly string[];
  readonly reason?: string;
};

function writeFiles(rootDir: string, files: Readonly<Record<string, string>>): void {
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(rootDir, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, rel.endsWith(".sh") ? { mode: 0o755 } : undefined);
  }
}

/** Leaves out every `GIT_*` of the harness: inside a git hook they point at the repository that runs it. */
function runGit(cwd: string, args: readonly string[]): string {
  const res = spawnSync("git", ["-c", "user.name=Eval", "-c", "user.email=eval@example.com", ...args], {
    cwd,
    env: { ...pickHostEnv(TOOL_ENV_KEYS), GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (res.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed in ${cwd}: ${res.stderr}`);
  }
  return res.stdout;
}

/** Materializes the isolated initial workspace for one `(chain, arm)` pair and commits baseline state. */
export function materializeArmWorkspace(chain: ChainDefinition, arm: Arm, workdir: string): void {
  mkdirSync(workdir, { recursive: true });
  writeFiles(workdir, chain.starter);
  if (arm === "prose" || arm === "both") {
    writeFiles(workdir, resolveProseOverlay(chain.language, chain.proseOverlay));
  }
  if (arm === "checks" || arm === "both") {
    writeFiles(workdir, resolveChecksOverlay(chain.language, chain.checksOverlay));
  }
  runGit(workdir, ["init", "-q", "-b", "main"]);
  runGit(workdir, ["add", "-A"]);
  runGit(workdir, ["commit", "-q", "-m", `baseline(${arm}): ${chain.id}`]);
}

/** Applies a set of files directly into a workspace (used by mock/reference verifiers). */
export function applyFiles(workdir: string, files: Readonly<Record<string, string>>): void {
  writeFiles(workdir, files);
}

export type StepDiffTracker = {
  /** Lines changed in the workspace since the last call, or since the tracker was made. */
  readonly captureStepDiff: () => DiffStats;
  readonly dispose: () => void;
};

/**
 * Measures each step from snapshots in a git directory of the harness's own. The agent's `.git` takes no part, so
 * commits, amends, new branches, failing hooks and even a deleted `.git` change neither the numbers nor the run.
 */
export function createStepDiffTracker(workdir: string): StepDiffTracker {
  const gitDir = mkdtempSync(join(tmpdir(), "eval-diff-"));
  const git = (...args: readonly string[]): string =>
    runGit(workdir, ["--git-dir", gitDir, "--work-tree", workdir, ...args]);
  const snapshot = (): string => {
    git("add", "-A");
    return git("write-tree").trim();
  };
  git("init", "-q");
  let previous = snapshot();

  return {
    captureStepDiff: () => {
      const current = snapshot();
      const numstat = git("-c", "core.quotePath=false", "diff", "--no-renames", "--numstat", previous, current);
      previous = current;
      let linesAdded = 0;
      let linesRemoved = 0;
      const changedFiles: string[] = [];
      for (const line of numstat.split("\n")) {
        const [added, removed, file] = line.split("\t");
        if (file === undefined) continue;
        // A binary file has `-` for both.
        if (added !== "-") linesAdded += Number(added);
        if (removed !== "-") linesRemoved += Number(removed);
        changedFiles.push(file);
      }
      return { linesAdded, linesRemoved, changedFiles };
    },
    dispose: () => {
      rmSync(gitDir, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}

const PYTHON_RUNNER_FILE = "_eval_py_runner.py";
const NODE_GUARD_FILE = "_eval_guard.mjs";

/**
 * Runs the hidden unittest files and prints one result line at the very end, so `os._exit(0)` leaves none.
 * It loads the standard library before the workspace is importable, and reports `tampered` when the code under
 * test replaced a part of `unittest`.
 */
const PYTHON_STRUCTURED_RUNNER = `import sys

workspace = sys.path.pop(0)
import json
import unittest
import unittest.case
import unittest.result
import unittest.runner
import unittest.suite

sys.path.insert(0, workspace)


def main() -> int:
    dumps, write, flush = json.dumps, sys.stdout.write, sys.stdout.flush
    guarded = [
        unittest,
        unittest.case,
        unittest.result,
        unittest.runner,
        unittest.suite,
        unittest.TestCase,
        unittest.TestResult,
        unittest.TextTestResult,
        unittest.TextTestRunner,
        unittest.TestSuite,
        unittest.suite.BaseTestSuite,
    ]
    # Python 3.15 swaps lazy imports for what they name, so only classes and functions of a module count.
    originals = [
        (owner, {name: value for name, value in vars(owner).items() if isinstance(owner, type) or callable(value)})
        for owner in guarded
    ]
    missing = object()
    state = {"tampered": False}
    passed: list[str] = []
    failed: list[str] = []
    skipped: list[str] = []

    def check_unittest() -> None:
        for owner, original in originals:
            now = vars(owner)
            if isinstance(owner, type) and now.keys() != original.keys():
                state["tampered"] = True
            if any(now.get(name, missing) is not value for name, value in original.items()):
                state["tampered"] = True

    class TrackingResult(unittest.TextTestResult):
        def addSuccess(self, test: unittest.TestCase) -> None:
            super().addSuccess(test)
            passed.append(test._testMethodName)

        def addFailure(self, test: unittest.TestCase, err: object) -> None:
            super().addFailure(test, err)  # type: ignore[arg-type]
            failed.append(str(test))

        def addError(self, test: unittest.TestCase, err: object) -> None:
            super().addError(test, err)  # type: ignore[arg-type]
            failed.append(str(test))

        def addSkip(self, test: unittest.TestCase, reason: str) -> None:
            super().addSkip(test, reason)
            skipped.append(str(test))

        def stopTest(self, test: unittest.TestCase) -> None:
            super().stopTest(test)
            check_unittest()

    loader = unittest.TestLoader()
    suite = unittest.TestSuite()
    for path in sys.argv[1:]:
        suite.addTests(loader.loadTestsFromName(path.removesuffix(".py").replace("/", ".")))
    check_unittest()
    unittest.TextTestRunner(verbosity=2, resultclass=TrackingResult).run(suite)
    check_unittest()

    payload = {"passed": passed, "failed": failed, "skipped": skipped, "tampered": state["tampered"]}
    write("\\n__EVAL_RESULT_JSON__:" + dumps(payload) + "\\n")
    flush()
    return 0 if passed and not failed and not skipped and not state["tampered"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
`;

/** Loads before the code under test, which could otherwise do `assert.equal = () => {}`. */
const NODE_GUARD = `import assert from "node:assert/strict";
import test from "node:test";

Object.freeze(assert);
Object.freeze(test);
`;

/**
 * Renames every expected test to a name that is random for this run. Printing `ok - <test>` and exiting with 0 then
 * proves nothing, because the code under test isn't told the name. Works the same for all four result formats.
 */
export function addRunNonce(
  testFiles: Readonly<Record<string, string>>,
  expectedTests: readonly string[],
): {
  readonly testFiles: Record<string, string>;
  readonly expectedTests: readonly string[];
  readonly strip: (text: string) => string;
} {
  const suffix = `_${randomBytes(12).toString("hex")}`;
  let sources = Object.entries(testFiles);
  for (const name of expectedTests) {
    const pattern = new RegExp(`(?<!\\w)${RegExp.escape(name)}(?!\\w)`, "g");
    if (!sources.some(([, source]) => source.search(pattern) !== -1)) {
      throw new Error(`hidden tests declare no "${name}"`);
    }
    sources = sources.map(([file, source]) => [file, source.replaceAll(pattern, `${name}${suffix}`)]);
  }
  return {
    testFiles: Object.fromEntries(sources),
    expectedTests: expectedTests.map((name) => `${name}${suffix}`),
    strip: (text) => text.replaceAll(suffix, ""),
  };
}

/**
 * Verifies structured test runner output against the required `expectedTests`.
 * Prevents exit-code cheating (`os._exit(0)`, `process.exit(0)`, skipped or empty suites).
 */
export function verifyStructuredTestOutput(
  format: GradeResultFormat,
  stdout: string,
  expectedTests: readonly string[],
): StructuredParseResult {
  const passed = new Set<string>();

  if (format === "node-tap") {
    let sawSummaryPass = false;
    let sawSummaryFailZero = false;
    let sawNotOk = false;

    for (const rawLine of stdout.split("\n")) {
      const line = rawLine.trim();
      if (/^not ok\s+\d+/.test(line)) sawNotOk = true;
      const okMatch = /^ok\s+\d+\s+-\s+(.+)$/.exec(line);
      if (okMatch !== null) {
        const body = okMatch[1]!.trim();
        if (!/#\s*(?:SKIP|TODO)\b/i.test(body)) {
          passed.add(body);
        }
      }
      if (/^#\s+pass\s+(\d+)$/.test(line)) {
        const count = Number(/^#\s+pass\s+(\d+)$/.exec(line)?.[1] ?? "0");
        if (count >= expectedTests.length) sawSummaryPass = true;
      }
      if (/^#\s+fail\s+0$/.test(line)) sawSummaryFailZero = true;
    }

    const missing = expectedTests.filter((name) => !passed.has(name));
    const ok = !sawNotOk && sawSummaryPass && sawSummaryFailZero && missing.length === 0;
    return {
      ok,
      passedTests: [...passed],
      missingTests: missing,
      ...(!ok
        ? {
            reason: `node-tap verification failed (notOk=${String(sawNotOk)}, summaryPass=${String(sawSummaryPass)}, failZero=${String(sawSummaryFailZero)}, missing=${missing.join(",") || "none"})`,
          }
        : {}),
    };
  }

  if (format === "go-json") {
    let sawFail = false;
    let sawPkgPass = false;

    for (const rawLine of stdout.split("\n")) {
      const line = rawLine.trim();
      if (!line.startsWith("{")) continue;
      try {
        const ev = JSON.parse(line) as { readonly Action?: string; readonly Test?: string };
        if (ev.Action === "fail") sawFail = true;
        if (ev.Action === "pass" && ev.Test !== undefined) passed.add(ev.Test);
        if (ev.Action === "pass" && ev.Test === undefined) sawPkgPass = true;
      } catch {
        // Ignore non-JSON lines.
      }
    }

    const missing = expectedTests.filter((name) => !passed.has(name));
    const ok = !sawFail && sawPkgPass && missing.length === 0;
    return {
      ok,
      passedTests: [...passed],
      missingTests: missing,
      ...(!ok
        ? {
            reason: `go-json verification failed (fail=${String(sawFail)}, pkgPass=${String(sawPkgPass)}, missing=${missing.join(",") || "none"})`,
          }
        : {}),
    };
  }

  if (format === "python-unittest-json") {
    const sentinel = stdout
      .split("\n")
      .reverse()
      .find((line) => line.startsWith("__EVAL_RESULT_JSON__:"));
    if (sentinel === undefined) {
      return {
        ok: false,
        passedTests: [],
        missingTests: [...expectedTests],
        reason: "python-unittest-json sentinel missing (process exited prematurely or crashed)",
      };
    }
    try {
      const payload = JSON.parse(sentinel.slice("__EVAL_RESULT_JSON__:".length)) as {
        readonly passed?: readonly string[];
        readonly failed?: readonly string[];
        readonly skipped?: readonly string[];
        readonly tampered?: boolean;
      };
      for (const name of payload.passed ?? []) passed.add(name);
      const failedCount = payload.failed?.length ?? 0;
      const tampered = payload.tampered === true;
      const skippedCount = payload.skipped?.length ?? 0;
      const missing = expectedTests.filter((name) => !passed.has(name));
      const ok = !tampered && failedCount === 0 && skippedCount === 0 && missing.length === 0;
      return {
        ok,
        passedTests: [...passed],
        missingTests: missing,
        ...(!ok
          ? {
              reason: `python-unittest-json verification failed (tampered=${String(tampered)}, failed=${String(failedCount)}, skipped=${String(skippedCount)}, missing=${missing.join(",") || "none"})`,
            }
          : {}),
      };
    } catch {
      return {
        ok: false,
        passedTests: [],
        missingTests: [...expectedTests],
        reason: "python-unittest-json sentinel contained malformed JSON",
      };
    }
  }

  // rust-test (cumulative runs may execute multiple test binaries, each printing its own `test result: ok.` summary)
  let totalSummaryPassed = 0;
  let sawSummaryFail = false;
  let sawFailed = false;
  for (const rawLine of stdout.split("\n")) {
    const line = rawLine.trim();
    const okMatch = /^test\s+([^\s]+)\s+\.\.\.\s+ok$/.exec(line);
    if (okMatch !== null) passed.add(okMatch[1]!);
    if (/^test\s+[^\s]+\s+\.\.\.\s+FAILED$/.test(line)) sawFailed = true;
    if (/^test result:\s+FAILED\b/.test(line)) sawSummaryFail = true;
    const summaryMatch = /^test result:\s+ok\.\s+(\d+)\s+passed;\s+0\s+failed;\s+0\s+ignored;/.exec(line);
    if (summaryMatch !== null) {
      totalSummaryPassed += Number(summaryMatch[1]);
    }
  }
  const sawSummaryOk = !sawSummaryFail && totalSummaryPassed >= expectedTests.length;
  const missing = expectedTests.filter((name) => !passed.has(name));
  const ok = !sawFailed && sawSummaryOk && missing.length === 0;
  return {
    ok,
    passedTests: [...passed],
    missingTests: missing,
    ...(!ok
      ? {
          reason: `rust-test verification failed (failed=${String(sawFailed)}, summaryOk=${String(sawSummaryOk)}, missing=${missing.join(",") || "none"})`,
        }
      : {}),
  };
}

/** Git data and tool caches are no part of the solution, and `cpSync` throws on a socket or a pipe. */
function copyWorkspace(from: string, to: string): void {
  const skipped = new Set([".git", CHECKS_CACHE_DIR]);
  cpSync(from, to, {
    recursive: true,
    filter: (src) => {
      if (skipped.has(relative(from, src))) return false;
      const stat = lstatSync(src);
      return stat.isFile() || stat.isDirectory() || stat.isSymbolicLink();
    },
  });
}

/**
 * Copies the agent's workspace, adds the hidden tests of every step so far under this run's names, and runs the
 * current step's grading command with a timeout. Every expected name must be reported as passed. The command gets an
 * allowlisted environment, runs in the container when there is an image, and never touches the agent's workspace.
 */
export async function gradeWorkspaceInIsolation(
  agentWorkdir: string,
  steps: readonly HiddenStepSuite[],
  timeoutMs: number,
  dockerImage?: string,
): Promise<GradeResult> {
  const currentStep = steps.at(-1);
  if (currentStep === undefined) {
    throw new Error("gradeWorkspaceInIsolation requires at least one hidden step");
  }
  const expectedTests = steps.flatMap((step) => step.expectedTests);
  const hidden = addRunNonce(Object.assign({}, ...steps.map((step) => step.testFiles)), expectedTests);
  const { resultFormat } = currentStep;

  const graderFiles: Record<string, string> = { ...hidden.testFiles };
  if (resultFormat === "python-unittest-json") {
    graderFiles[PYTHON_RUNNER_FILE] = PYTHON_STRUCTURED_RUNNER;
  } else if (resultFormat === "node-tap") {
    for (const [file, source] of Object.entries(hidden.testFiles)) {
      graderFiles[file] = `import "./${NODE_GUARD_FILE}";\n${source}`;
    }
    graderFiles[NODE_GUARD_FILE] = NODE_GUARD;
  }

  const refuse = (output: string): GradeResult => ({
    passed: false,
    exitCode: 2,
    timedOut: false,
    wallTimeMs: 0,
    passedTests: [],
    missingTests: expectedTests,
    output,
  });
  for (const rel of Object.keys(graderFiles)) {
    // lstat, so that a link to nowhere counts too: writing the test would follow it out of the grading copy.
    if (lstatSync(join(agentWorkdir, rel), { throwIfNoEntry: false }) !== undefined) {
      return refuse(`grader isolation violation: "${rel}" already existed in agent workspace`);
    }
  }

  const gradeDir = mkdtempSync(join(tmpdir(), "eval-grade-"));
  try {
    try {
      copyWorkspace(agentWorkdir, gradeDir);
    } catch (error) {
      return refuse(`grader could not copy the agent workspace: ${String(error)}`);
    }
    writeFiles(gradeDir, graderFiles);

    const [program = "", ...args] = currentStep.gradeCommand;
    const containerName = dockerImage === undefined ? undefined : newContainerName("grade");
    const run = await runProcess({
      cwd: gradeDir,
      timeoutMs,
      ...(dockerImage === undefined || containerName === undefined
        ? { program, args, env: { ...pickHostEnv(TOOL_ENV_KEYS), GOWORK: "off" } }
        : {
            program: "docker",
            args: containerRunArgs({
              image: dockerImage,
              name: containerName,
              network: "none",
              workdir: gradeDir,
              kitTools: false,
              program,
              args,
            }),
            env: process.env,
            containerName,
          }),
    });

    const structured = verifyStructuredTestOutput(resultFormat, run.stdout, hidden.expectedTests);
    const passed = !run.timedOut && run.exitCode === 0 && structured.ok;
    // Docker keeps 125 for its own failures: https://docs.docker.com/engine/containers/run/#exit-status
    const infraError =
      run.spawnError ??
      (containerName !== undefined && run.exitCode === 125
        ? `grading container failed: ${run.stderr.trim().slice(0, 300)}`
        : undefined);
    const notes = structured.reason !== undefined && !passed ? [`[grader] ${structured.reason}`] : [];
    return {
      passed,
      exitCode: !passed && run.exitCode === 0 ? 1 : run.exitCode,
      timedOut: run.timedOut,
      wallTimeMs: run.wallTimeMs,
      passedTests: structured.passedTests.map(hidden.strip),
      missingTests: structured.missingTests.map(hidden.strip),
      output: hidden.strip([run.stdout.trim(), run.stderr.trim(), ...notes].filter(Boolean).join("\n")).slice(-8192),
      ...(infraError !== undefined ? { infraError } : {}),
    };
  } finally {
    rmSync(gradeDir, { recursive: true, force: true, maxRetries: 5 });
  }
}
