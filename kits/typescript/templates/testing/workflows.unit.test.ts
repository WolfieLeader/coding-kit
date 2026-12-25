import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * Copy-and-adapt CI workflow billing, speed, and determinism guard.
 *
 * Enforces high-leverage CI contracts without extra YAML dependencies:
 * 1. Exact allowed workflow triggers (prevents accidental duplicate push + pull_request runs).
 * 2. No job skips a draft PR, unless the workflow runs again when the PR is ready. GitHub counts a
 *    skipped required check as passed, so the draft could merge with nothing checked.
 * 3. Every Linux runner is pinned to ARM64 (`ubuntu-24.04-arm` — faster wall clock, lower cost).
 * 4. Every `actions/cache` `key` and `restore-keys` entry includes `runner.arch` to prevent
 *    cross-architecture binary cache poisoning.
 * 5. Integration test suites reuse a single shared database container instead of spawning one
 *    container per test file (+15-35s each), except explicitly allowlisted files.
 */

export interface WorkflowContract {
  readonly expectedTriggers: readonly string[];
  readonly expectedJobs: readonly string[];
  readonly allowedRunners: readonly string[];
  readonly requireCleanWorktreeStep?: boolean;
  readonly requireJobTimeouts?: boolean;
  readonly requireCheckoutNoPersistCredentials?: boolean;
  readonly forbidWorkflowLevelPrPaths?: boolean;
}

export interface WorkflowViolation {
  readonly rule: string;
  readonly detail: string;
}

function extractTopLevelSection(yaml: string, key: string): string {
  const lines = yaml.split(/\r?\n/);
  const start = lines.findIndex((line) => new RegExp(`^${key}:\\s*(?:#.*)?$`).test(line));
  if (start === -1) return "";
  const out: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.length > 0 && !/^\s/.test(line) && !line.startsWith("#")) break;
    out.push(line);
  }
  return out.join("\n");
}

function extractIndentedKeys(section: string, indentSpaces: number): string[] {
  const keys: string[] = [];
  const pattern = new RegExp(`^ {${String(indentSpaces)}}([a-zA-Z0-9_-]+):`);
  for (const line of section.split(/\r?\n/)) {
    const match = pattern.exec(line);
    if (match?.[1] !== undefined) keys.push(match[1]);
  }
  return keys;
}

/** https://docs.github.com/en/pull-requests/reference/status-checks: a skipped job "will report its status as Success". */
export function findDraftSkip(yaml: string): WorkflowViolation[] {
  const code = yaml.replaceAll(/(^|\s)#.*$/gm, "$1");
  const skipsDraft = extractTopLevelSection(code, "jobs").includes("pull_request.draft");
  if (!skipsDraft || extractTopLevelSection(code, "on").includes("ready_for_review")) return [];
  return [
    {
      rule: "draft-skip",
      detail:
        "a skipped required check counts as passed, and nothing runs again when a draft PR is ready: drop the draft condition, or list `ready_for_review` under `on.pull_request.types`",
    },
  ];
}

export function checkWorkflowContract(yaml: string, contract: WorkflowContract): WorkflowViolation[] {
  const violations: WorkflowViolation[] = [];

  const onSection = extractTopLevelSection(yaml, "on");
  const actualTriggers = extractIndentedKeys(onSection, 2).toSorted();
  const expectedTriggers = [...contract.expectedTriggers].toSorted();
  if (JSON.stringify(actualTriggers) !== JSON.stringify(expectedTriggers)) {
    violations.push({
      rule: "triggers",
      detail: `expected triggers [${expectedTriggers.join(", ")}], got [${actualTriggers.join(", ")}]`,
    });
  }

  const jobsSection = extractTopLevelSection(yaml, "jobs");
  const actualJobs = extractIndentedKeys(jobsSection, 2).toSorted();
  const expectedJobs = [...contract.expectedJobs].toSorted();
  if (JSON.stringify(actualJobs) !== JSON.stringify(expectedJobs)) {
    violations.push({
      rule: "jobs",
      detail: `expected jobs [${expectedJobs.join(", ")}], got [${actualJobs.join(", ")}]`,
    });
  }

  const allowedRunners = new Set(contract.allowedRunners);
  for (const match of yaml.matchAll(/^[ \t]+runs-on:[ \t]*([^\s#]+)/gm)) {
    const runner = match[1]!;
    if (!allowedRunners.has(runner)) {
      violations.push({
        rule: "runner-pin",
        detail: `runner "${runner}" is not in allowed runners [${contract.allowedRunners.join(", ")}]`,
      });
    }
  }

  violations.push(...findDraftSkip(yaml));

  if (contract.requireCleanWorktreeStep === true && !yaml.includes("git status --porcelain")) {
    violations.push({
      rule: "clean-worktree-gate",
      detail: "workflow must verify `git status --porcelain` is empty after running checks",
    });
  }

  if (contract.forbidWorkflowLevelPrPaths === true && /^\s{4}paths(?:-ignore)?:/m.test(onSection)) {
    violations.push({
      rule: "workflow-level-pr-paths",
      detail:
        "avoid workflow-level `paths:` / `paths-ignore:` under `on.pull_request`, which causes required status checks to stay permanently pending",
    });
  }

  if (contract.requireJobTimeouts === true) {
    const jobBlocks = jobsSection.split(/(?=^  [a-zA-Z0-9_-]+:\s*$)/m).filter((b) => /^  [a-zA-Z0-9_-]+:/.test(b));
    for (const block of jobBlocks) {
      const jobName = /^  ([a-zA-Z0-9_-]+):/.exec(block)?.[1] ?? "unknown";
      if (!/^[ \t]+timeout-minutes:[ \t]*\d+/m.test(block)) {
        violations.push({
          rule: "job-timeout",
          detail: `job "${jobName}" is missing an explicit timeout-minutes budget`,
        });
      }
    }
  }

  if (contract.requireCheckoutNoPersistCredentials === true) {
    const checkoutLines = yaml.split(/\r?\n/);
    for (let i = 0; i < checkoutLines.length; i++) {
      if (!/uses:\s*actions\/checkout@/.test(checkoutLines[i]!)) continue;
      let hasNoPersist = false;
      for (let j = i + 1; j < checkoutLines.length; j++) {
        const next = checkoutLines[j]!;
        if (/^\s*-\s/.test(next) || /^  [a-zA-Z0-9_-]+:/.test(next)) break;
        if (/^\s+persist-credentials:\s*false\b/.test(next)) {
          hasNoPersist = true;
          break;
        }
      }
      if (!hasNoPersist) {
        violations.push({
          rule: "checkout-persist-credentials",
          detail: `line ${String(i + 1)}: actions/checkout must set persist-credentials: false`,
        });
      }
    }
  }

  // Every actions/cache key and restore-keys block must include runner.arch.
  const lines = yaml.split(/\r?\n/);
  let inCacheStep = false;
  let inRestoreKeys = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^\s*-\s/.test(line)) {
      inCacheStep = false;
      inRestoreKeys = false;
    }
    if (/uses:\s*actions\/cache@/.test(line)) {
      inCacheStep = true;
      continue;
    }
    if (!inCacheStep) continue;

    if (/^\s+key:\s*\S/.test(line)) {
      inRestoreKeys = false;
      if (!line.includes("runner.arch")) {
        violations.push({
          rule: "cache-key-arch",
          detail: `line ${String(i + 1)}: actions/cache key must include \${{ runner.arch }}`,
        });
      }
      continue;
    }
    if (/^\s+restore-keys:\s*\|/.test(line)) {
      inRestoreKeys = true;
      continue;
    }
    if (inRestoreKeys) {
      if (/^\s+[a-zA-Z0-9_-]+:/.test(line)) {
        inRestoreKeys = false;
      } else if (line.trim().length > 0 && !line.trim().startsWith("#") && !line.includes("runner.arch")) {
        violations.push({
          rule: "cache-restore-key-arch",
          detail: `line ${String(i + 1)}: actions/cache restore-keys entry must include \${{ runner.arch }}`,
        });
      }
    }
  }

  return violations;
}

const DB_CONTAINER_SPAWN_RE = /\bnew\s+(?:PostgreSqlContainer|MySqlContainer|GenericContainer)\s*\(/;

/**
 * Guard integration tests so suites reuse one shared database container (e.g. from globalSetup)
 * rather than spawning an isolated container per test file.
 */
export function checkSingleSharedDbContainer(
  testDir: string,
  allowlist: ReadonlySet<string> = new Set(),
): readonly string[] {
  const offenders: string[] = [];
  const root = resolve(testDir);

  function walk(dir: string): void {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules" || entry.name === "dist") continue;
        walk(full);
      } else if (/\.(?:test|spec)\.(?:ts|tsx|mts)$/.test(entry.name)) {
        const rel = relative(root, full).replaceAll("\\", "/");
        if (allowlist.has(rel)) continue;
        const content = readFileSync(full, "utf8");
        if (DB_CONTAINER_SPAWN_RE.test(content)) {
          offenders.push(rel);
        }
      }
    }
  }

  walk(root);
  return offenders.toSorted();
}

describe("CI workflow & container guards", () => {
  it("verifies kits/github-actions/templates/verify.yml honors ARM64 runner, triggers, and clean-worktree gate", () => {
    const verifyYmlPath = resolve(
      fileURLToPath(new URL("../../../github-actions/templates/verify.yml", import.meta.url)),
    );
    const yaml = readFileSync(verifyYmlPath, "utf8");

    expect(
      checkWorkflowContract(yaml, {
        expectedTriggers: ["merge_group", "pull_request", "push"],
        expectedJobs: ["verify"],
        allowedRunners: ["ubuntu-24.04-arm"],
        requireCleanWorktreeStep: true,
        requireJobTimeouts: true,
        requireCheckoutNoPersistCredentials: true,
        forbidWorkflowLevelPrPaths: true,
      }),
    ).toStrictEqual([]);
  });

  it("verifies kits/github-actions/templates/image.yml honors ARM64 runner, triggers, timeouts, and a separate publish job", () => {
    const imageYmlPath = resolve(
      fileURLToPath(new URL("../../../github-actions/templates/image.yml", import.meta.url)),
    );
    const yaml = readFileSync(imageYmlPath, "utf8");

    expect(
      checkWorkflowContract(yaml, {
        expectedTriggers: ["merge_group", "pull_request", "push"],
        expectedJobs: ["image", "publish"],
        allowedRunners: ["ubuntu-24.04-arm"],
        requireJobTimeouts: true,
        requireCheckoutNoPersistCredentials: true,
        forbidWorkflowLevelPrPaths: true,
      }),
    ).toStrictEqual([]);
  });

  it("rejects x86 runners, missing runner.arch in cache keys, a draft skip, missing timeouts/persist-credentials, workflow PR paths, and extra jobs", () => {
    const badYaml = `name: Bad
on:
  pull_request:
    paths:
      - 'src/**'
  workflow_dispatch:
concurrency:
  group: ci-\${{ github.ref }}
jobs:
  verify:
    if: github.event.pull_request.draft == false
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@de0fac2e4500dabe0009e67214ff5f5447ce83dd
      - uses: actions/cache@0057852bfaa89a56745cba8c7296529d2fc39830
        with:
          path: ~/.cache
          key: deps-\${{ runner.os }}-\${{ hashFiles('pnpm-lock.yaml') }}
          restore-keys: |
            deps-\${{ runner.os }}-
  stray_wrapper:
    runs-on: ubuntu-24.04-arm`;

    const violations = checkWorkflowContract(badYaml, {
      expectedTriggers: ["pull_request"],
      expectedJobs: ["verify"],
      allowedRunners: ["ubuntu-24.04-arm"],
      requireCleanWorktreeStep: true,
      requireJobTimeouts: true,
      requireCheckoutNoPersistCredentials: true,
      forbidWorkflowLevelPrPaths: true,
    });

    const rules = new Set(violations.map((v) => v.rule));
    expect(rules).toStrictEqual(
      new Set([
        "triggers",
        "jobs",
        "runner-pin",
        "draft-skip",
        "clean-worktree-gate",
        "workflow-level-pr-paths",
        "job-timeout",
        "checkout-persist-credentials",
        "cache-key-arch",
        "cache-restore-key-arch",
      ]),
    );
  });

  it("finds a workflow template that skips a draft and doesn't run again when it is ready: none", () => {
    const templates = fileURLToPath(new URL("../../../github-actions/templates/", import.meta.url));
    const files = readdirSync(templates).filter((file) => file.endsWith(".yml"));
    expect(files).toContain("verify.yml");
    expect(files.filter((file) => findDraftSkip(readFileSync(join(templates, file), "utf8")).length > 0)).toStrictEqual(
      [],
    );
  });

  const guarded = (on: string, condition: string): string =>
    `on:\n${on}\njobs:\n  verify:\n    ${condition}\n    runs-on: ubuntu-24.04-arm\n`;
  const SKIP = "if: github.event_name != 'pull_request' || github.event.pull_request.draft == false";

  it.each([
    ["no list of events", "  pull_request:", SKIP],
    ["a list without ready_for_review", "  pull_request:\n    types: [opened, synchronize, reopened]", SKIP],
    ["ready_for_review only in a comment", "  pull_request: # not ready_for_review", SKIP],
    ["another way to write it", "  pull_request:", `if: \${{ !github.event.pull_request.draft }}`],
    ["a condition over two lines", "  pull_request:", "if: >-\n      !github.event.pull_request.draft"],
  ])("reports a job that skips a draft, with %s", (_, on, condition) => {
    expect(findDraftSkip(guarded(on, condition)).map(({ rule }) => rule)).toStrictEqual(["draft-skip"]);
  });

  it.each([
    ["runs again when the draft is ready", "  pull_request:\n    types: [synchronize, ready_for_review]", SKIP],
    ["checks a draft too", "  pull_request:", "if: github.event_name == 'pull_request'"],
    ["names a draft in a comment", "  pull_request:", "# No pull_request.draft condition here."],
  ])("accepts a workflow that %s", (_, on, condition) => {
    expect(findDraftSkip(guarded(on, condition))).toStrictEqual([]);
  });

  it("flags test files spawning per-file DB containers unless allowlisted", () => {
    const dir = mkdtempSync(join(tmpdir(), "coding-kit-shared-db-"));
    try {
      mkdirSync(join(dir, "integration"), { recursive: true });
      writeFileSync(join(dir, "integration/shared.test.ts"), "export const ok = true;\n");
      writeFileSync(
        join(dir, "integration/migration-lock.test.ts"),
        'const c = await new PostgreSqlContainer("postgres:18").start();\n',
      );
      writeFileSync(
        join(dir, "integration/leaky.test.ts"),
        'const c = await new PostgreSqlContainer("postgres:18").start();\n',
      );

      expect(checkSingleSharedDbContainer(dir, new Set(["integration/migration-lock.test.ts"]))).toStrictEqual([
        "integration/leaky.test.ts",
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
