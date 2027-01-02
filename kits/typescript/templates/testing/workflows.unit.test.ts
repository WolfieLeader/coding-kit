import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { workflowContracts } from "../../../github-actions/scripts/check-workflows.ts";

/** Pass the tracked paths and both real selectors, including root files read by multiple packages. */
export function installFilterDrift(
  paths: readonly string[],
  installs: (path: string) => boolean,
  verifies: (path: string) => boolean,
): string[] {
  if (paths.length === 0) throw new Error("No tracked paths to compare");
  return paths.filter((path) => installs(path) !== verifies(path));
}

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
 * 6. A step that downloads a file with `curl` or `wget` retries, and checks the file's checksum or
 *    signature.
 * 7. No `a && '' || b` in an expression: it always gives `b`.
 * 8. A pull request can't cancel another one's run, nor a draft the run that checks the ready one.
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
  const code = withoutComments(yaml);
  if (
    !readsDraft(valuesOf(extractTopLevelSection(code, "jobs"), "if")) ||
    extractTopLevelSection(code, "on").includes("ready_for_review")
  )
    return [];
  return [
    {
      rule: "draft-skip",
      detail:
        "a skipped required check counts as passed, and nothing runs again when a draft PR is ready: drop the draft condition, or list `ready_for_review` under `on.pull_request.types`",
    },
  ];
}

function withoutComments(yaml: string): string {
  return yaml.replaceAll(/(^|\s)#.*$/gm, "$1");
}

/** A top-level key with its value, also when the value is on the same line. */
function topLevelEntry(yaml: string, key: string): string {
  const lines = yaml.split(/\r?\n/);
  const start = lines.findIndex((line) => line.startsWith(`${key}:`));
  if (start === -1) return "";
  const length = lines.slice(start + 1).findIndex((line) => /^[^\s#]/.test(line));
  return lines.slice(start, length === -1 ? undefined : start + 1 + length).join("\n");
}

interface YamlValue {
  readonly line: number;
  readonly indent: number;
  readonly text: string;
}

/** Every value of a key, at any depth, with the lines of a block (`run: |`) or a folded condition (`if: >-`). */
function valuesOf(yaml: string, key: string): YamlValue[] {
  const lines = yaml.split(/\r?\n/);
  const opening = new RegExp(`^(\\s*(?:-\\s+)?)${key}:(?:\\s+(.*))?$`);
  const values: YamlValue[] = [];
  for (let i = 0; i < lines.length; i++) {
    const match = opening.exec(lines[i]!);
    if (match === null) continue;
    const line = i + 1;
    const text = [(match[2] ?? "").replace(/^[|>][-+\d]*\s*$/, "")];
    while (i + 1 < lines.length && (lines[i + 1]!.trim() === "" || lines[i + 1]!.search(/\S/) > match[1]!.length)) {
      i++;
      text.push(lines[i]!);
    }
    values.push({ line, indent: match[1]!.length, text: text.join("\n") });
  }
  return values;
}

function readsDraft(conditions: readonly YamlValue[]): boolean {
  return conditions.some(({ text }) => text.includes("pull_request.draft"));
}

const VERIFIES =
  /\b(?:sha(?:256|384|512)sum|shasum|openssl\s+dgst|b[23]sum|gpg\s.*--verify|minisign|cosign\s+verify|gh\s+attestation\s+verify)/;
/** Also behind `sudo -E`, `env A=1` or a path, as in `| sudo -u root /bin/sh`. */
const UNPACKS_OR_RUNS =
  /\|\s*(?:(?:sudo|env|command|exec)\s+(?:-u\s+[^\s|]+\s+|-(?!u\s)[^\s|]+\s+|\w+=[^\s|]*\s+)*)*(?:\/[^\s|]*\/)?(?:(?:ba|da|z)?sh|tar|bsdtar|gunzip|gzip|xz|zstd)\b/;
const INSIDE_SHELL = /\b(?:eval|source|(?:ba|da|z)?sh(?:\s+-\S+)*)\s+["']?[<$]\($/;
/** `curl` or `wget` as a word that no command runs. */
const NAMED_ONLY = /\b(?:install|add|command\s+-v)\s[^;&|(]*$/;
const LOOPBACK = /\/\/(?:localhost|127\.0\.0\.1|\[::1\])/;
/** With a method or a body it is a call to an API. */
const CURL_API_CALL = /\s(?:-X|--request|-d|--data[a-z-]*|--json|-F|--form|-T|--upload-file)\b/;
/** With `--spider`, `wget` only asks whether the file is there. */
const WGET_NO_FILE = /\s--(?:spider|method|post-data|post-file|body-data|body-file)\b/;
/** The sums and signatures that the other files are checked against. */
const PROOF_FILE = /(?:sums?(?:\.txt)?|\.(?:sha\d+|sig|asc|pem|minisig|sigstore))$/i;

/** The file that a `curl` or `wget` command writes; undefined when it writes none. */
function downloadedFile(command: string): string | undefined {
  const wget = command.startsWith("wget");
  const named = wget
    ? /\s(?:-[a-zA-Z]*O|--output-document[=\s])\s*(\S+)/.exec(command)
    : /\s(?:-[a-zA-Z]*o|--output[=\s])\s*(\S+)/.exec(command);
  const file = named?.[1] ?? /[^\d&>]1?>>?\s*([^\s&>]+)/.exec(command)?.[1];
  const remoteName = wget || /\s(?:-[a-zA-Z]*O|--remote-name)\b/.test(command);
  const url = /https?:\/\/[^\s"')]+/.exec(command) ?? /(?<=\s["']?)\$(?:\{\{[^}]*\}\})?[^\s"')]*/.exec(command);
  const path = file ?? (remoteName ? url?.[0] : undefined);
  if (path === undefined || /^["']?(?:-|\/dev\/\w+|\$\{?GITHUB_[A-Z_]+\}?)["']?$/.test(path)) return undefined;
  return path.replaceAll(/["']/g, "").split("/").at(-1);
}

/**
 * Whether the rest of the step checks this file, or a whole file of sums (`sha256sum --check SHA256SUMS`).
 * A name that is only in a variable can't be compared, so any check counts for it.
 */
function isVerified(file: string, rest: string): boolean {
  const lines = rest.split("\n");
  return lines.some((line, i) => {
    if (!VERIFIES.test(line)) return false;
    if (file.startsWith("$")) return true;
    if (line.includes("<<")) return lines.slice(i).join("\n").includes(file);
    return line.includes(file) || (/\s(?:-c|--check)\b/.test(line) && !line.includes("|"));
  });
}

/**
 * Downloads that one network error fails, or that nobody checks. `wget` tries 20 times on its own:
 * https://www.gnu.org/software/wget/manual/html_node/Download-Options.html. Health checks on the
 * runner itself, API calls and JSON answers are not downloads.
 */
export function findUnsafeDownloads(yaml: string): WorkflowViolation[] {
  const violations: WorkflowViolation[] = [];
  for (const { line, text } of valuesOf(yaml, "run")) {
    const script = withoutComments(text).replaceAll(/\\\n\s*/g, " ");
    for (const match of script.matchAll(/\b(?:curl|wget)\s(?:[^\n;&|]|&(?!&)|\|(?!\|))*/g)) {
      const command = match[0];
      // Only the first stage downloads: `-d` in `| base64 -d` is not `curl`'s.
      const stage = command.split("|")[0]!;
      const wget = stage.startsWith("wget");
      const before = script.slice(script.lastIndexOf("\n", match.index) + 1, match.index);
      if (!/:\/\/|\$/.test(stage) || LOOPBACK.test(stage) || NAMED_ONLY.test(before)) continue;
      if ((wget ? WGET_NO_FILE : CURL_API_CALL).test(stage)) continue;
      const piped = UNPACKS_OR_RUNS.test(command) || INSIDE_SHELL.test(before);
      const file = downloadedFile(stage);
      if (!piped && (file === undefined || file.endsWith(".json"))) continue;

      const where = `step at line ${String(line)}: the download of ${piped ? "a piped file" : `"${file ?? ""}"`}`;
      const retries = wget ? !/\s(?:-t|--tries)[=\s]*1\b/.test(stage) : /\s--retry[=\s]+[1-9]/.test(stage);
      if (!retries && !/retry|\buntil\b/.test(before)) {
        violations.push({
          rule: "download-retry",
          detail: `${where} fails on one network error: let it try again, as \`curl --retry 5\` does`,
        });
      }
      const rest = script.slice(match.index + command.length);
      if (piped || (!PROOF_FILE.test(file ?? "") && !isVerified(file ?? "", rest))) {
        violations.push({
          rule: "download-checksum",
          detail: `${where} is never checked: save it, then \`echo "<sha256>  <file>" | sha256sum --check\` before you use it`,
        });
      }
    }
  }
  return violations;
}

/**
 * `a && b || c` gives `c` when `b` is falsy. zizmor's `unsound-ternary` reports it inside `${{ }}`;
 * this also reads an `if:` without the braces.
 */
export function findFalsyTernaries(yaml: string): WorkflowViolation[] {
  // In a value in single quotes, YAML writes each quote twice.
  const code = withoutComments(yaml).replaceAll(
    /^(\s*(?:-\s+)?[\w-]+:\s+)'(.*)'\s*$/gm,
    (_, key: string, value: string) => key + value.replaceAll("''", "'"),
  );
  const conditions = valuesOf(code, "if").map(({ text }) => text.replaceAll(/\$\{\{[\s\S]*?\}\}/g, ""));
  const expressions = [...code.matchAll(/\$\{\{[\s\S]*?\}\}/g)].map(([text]) => text);
  return [...expressions, ...conditions]
    .flatMap((text) => text.match(/&&[\s(]*(?:''|false|null|-?0(?:\.0+)?)[\s)]*\|\|/g) ?? [])
    .map((found) => ({
      rule: "falsy-ternary",
      detail: `\`${found}\` never gives its middle value, because that value is falsy: turn the condition around, or use \`case()\``,
    }));
}

/** The group of a `concurrency` value that cancels a run in progress. */
function cancellingGroup(concurrency: string): string | undefined {
  const cancel = /cancel-in-progress:\s*(\$\{\{.*?\}\}|[^\s,}]+)/.exec(concurrency);
  return cancel === null || cancel[1] === "false" ? undefined : concurrency.replace(cancel[0], "");
}

/** A job that only runs on another event, such as a deploy after a push to `main`. */
function skipsPullRequests(condition: string): boolean {
  return (
    /\bgithub\.(?:event_name|ref|ref_name)\s*==\s*'|\bgithub\.event_name\s*!=\s*'pull_request/.test(condition) &&
    !/==\s*'pull_request/.test(condition)
  );
}

/** Runs of a pull request workflow that another run cancels, though nothing else checks what they check. */
export function findUnsafeCancel(yaml: string): WorkflowViolation[] {
  const code = withoutComments(yaml);
  const on = topLevelEntry(code, "on");
  if (!/\bpull_request(?:_target)?\b/.test(on)) return [];

  const jobs = extractTopLevelSection(code, "jobs");
  const scopes = [{ concurrency: topLevelEntry(code, "concurrency"), conditions: valuesOf(jobs, "if") }];
  for (const job of jobs.split(/(?=^ {2}[\w-]+:\s*$)/m)) {
    const conditions = valuesOf(job, "if");
    if (conditions.some(({ indent, text }) => indent === 4 && skipsPullRequests(text))) continue;
    const concurrency = valuesOf(job, "concurrency").find(({ indent }) => indent === 4)?.text ?? "";
    // GitHub's docs don't say whether a job that its own `if` skips enters its group: only its steps count.
    scopes.push({ concurrency, conditions: conditions.filter(({ indent }) => indent > 4) });
  }

  // On `pull_request_target`, `github.ref` and `github.sha` are the base branch's.
  const ownGroup = /\bpull_request_target\b/.test(on)
    ? /\bhead_ref\b|\brun_id\b|\bpull_request\.(?:number|id|head)\b|\bevent\.number\b/
    : /\bhead_ref\b|\brun_id\b|\bpull_request\.(?:number|id|head)\b|\bevent\.number\b|\bgithub\.(?:ref|ref_name|sha)\b/;
  const violations: WorkflowViolation[] = [];
  for (const { concurrency, conditions } of scopes) {
    const group = cancellingGroup(concurrency);
    if (group === undefined) continue;
    if (!ownGroup.test(group)) {
      violations.push({
        rule: "concurrency-shared",
        detail:
          "every pull request is in one concurrency group, so each cancels the others' runs: add `github.event.pull_request.number || github.ref` to the group",
      });
    }
    if (readsDraft(conditions) && !group.includes("pull_request.draft")) {
      violations.push({
        rule: "concurrency-draft",
        detail:
          "a late run for the draft can cancel the run for the ready PR, and what it skips counts as passed: drop the draft condition, or add `github.event.pull_request.draft` to the group",
      });
    }
  }
  return violations;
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

  violations.push(
    ...findDraftSkip(yaml),
    ...findUnsafeDownloads(yaml),
    ...findFalsyTernaries(yaml),
    ...findUnsafeCancel(yaml),
  );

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

  for (const finding of workflowContracts(new Map([["workflow.yml", yaml]]))) {
    violations.push({
      rule: finding.message.startsWith("restore-keys ") ? "cache-restore-key-arch" : finding.rule,
      detail: `line ${finding.line}: ${finding.message}`,
    });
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

  it("verifies kits/github-actions/templates/ratchet-diff.yml has one job that stops a pull request and one that only reports", () => {
    const path = fileURLToPath(new URL("../../../github-actions/templates/ratchet-diff.yml", import.meta.url));
    const yaml = readFileSync(path, "utf8");

    expect(
      checkWorkflowContract(yaml, {
        expectedTriggers: ["merge_group", "pull_request"],
        expectedJobs: ["ratchet", "shadow"],
        allowedRunners: ["ubuntu-24.04-arm"],
        requireJobTimeouts: true,
        requireCheckoutNoPersistCredentials: true,
        forbidWorkflowLevelPrPaths: true,
      }),
    ).toStrictEqual([]);

    const [ratchet = "", shadow = ""] = withoutComments(yaml).split("\n  shadow:\n");
    expect(ratchet).toContain("run: node scripts/ratchet-diff.ts\n");
    expect(ratchet).not.toMatch(/--shadow|continue-on-error/);
    expect(shadow).toContain("node scripts/ratchet-diff.ts --shadow");
    expect(shadow).toContain("\n    continue-on-error: true\n");
  });

  // promote-prod.yml deploys a commit of main only when its Verify run and its image are there. In a group that
  // main shares, the next push cancels them.
  it.each(["verify", "image"])("gives each commit of main a %s.yml run that no later push cancels", (name) => {
    const path = fileURLToPath(new URL(`../../../github-actions/templates/${name}.yml`, import.meta.url));
    const concurrency = topLevelEntry(withoutComments(readFileSync(path, "utf8")), "concurrency");
    expect(concurrency).toContain(`group: ${name}-\${{ github.event_name == 'push' && github.sha || github.ref }}`);
    expect(concurrency).toContain(`cancel-in-progress: \${{ github.event_name != 'push' }}`);
  });

  it("rejects x86 runners, missing runner.arch in cache keys, a draft skip, unsafe downloads, ternaries and cancels, missing timeouts/persist-credentials, workflow PR paths, and extra jobs", () => {
    const badYaml = `name: Bad
on:
  pull_request:
    paths:
      - 'src/**'
  workflow_dispatch:
concurrency:
  group: ci-\${{ github.workflow }}
  cancel-in-progress: true
jobs:
  verify:
    if: github.event.pull_request.draft == false
    runs-on: ubuntu-latest
    env:
      MODE: \${{ inputs.fast && '' || 'full' }}
    steps:
      - run: curl -fsSLO https://example.com/tool.tgz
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
        "download-retry",
        "download-checksum",
        "falsy-ternary",
        "concurrency-shared",
        "concurrency-draft",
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
    ["only passes the draft flag on", "  pull_request:", `env:\n      DRAFT: \${{ github.event.pull_request.draft }}`],
    ["names a draft in a comment", "  pull_request:", "# No pull_request.draft condition here."],
  ])("accepts a workflow that %s", (_, on, condition) => {
    expect(findDraftSkip(guarded(on, condition))).toStrictEqual([]);
  });

  const step = (...script: readonly string[]): string =>
    [
      "jobs:",
      "  a:",
      "    steps:",
      "      - run: |",
      ...script.map((line) => `          ${line}`),
      "        shell: bash",
    ].join("\n");
  const rulesOf = (violations: readonly WorkflowViolation[]): string[] => violations.map(({ rule }) => rule);
  const CHECKED = 'echo "$SUM  tool.tgz" | sha256sum --check';

  it.each([
    ["no retry", ["curl -fsSL -o tool.tgz https://example.com/tool.tgz", CHECKED], ["download-retry"]],
    ["no checksum", ["curl -fsSL --retry 5 -o tool.tgz https://example.com/tool.tgz"], ["download-checksum"]],
    [
      "neither, over two lines",
      ["curl -fsSLO \\", "  https://example.com/tool.tgz"],
      ["download-retry", "download-checksum"],
    ],
    ["`--retry 0`", ["curl --retry 0 --output tool.tgz https://example.com/tool.tgz", CHECKED], ["download-retry"]],
    ["one try with wget", ["wget --tries=1 https://example.com/tool.tgz", CHECKED], ["download-retry"]],
    ["wget and no checksum", ["wget -qO tool.tgz https://example.com/tool.tgz"], ["download-checksum"]],
    ["a redirect", ["curl --retry 5 https://example.com/tool > tool"], ["download-checksum"]],
    [
      "the check of another file",
      ["curl --retry 5 -o other https://example.com/other", CHECKED],
      ["download-checksum"],
    ],
    [
      "the check in a comment",
      ["curl --retry 5 -o tool.tgz https://example.com/tool.tgz", `# ${CHECKED}`],
      ["download-checksum"],
    ],
    [
      "a check before the download",
      [CHECKED, "curl --retry 5 -o tool.tgz https://example.com/tool.tgz"],
      ["download-checksum"],
    ],
    ["a pipe to a shell", ["curl --retry 5 -fsSL https://example.com/install.sh | sudo bash"], ["download-checksum"]],
    ["a pipe to tar", ["curl --retry 5 -fsSL https://example.com/tool.tgz | tar -xz"], ["download-checksum"]],
    ["a shell around it", ['sh -c "$(curl --retry 5 -fsSL https://example.com/install.sh)"'], ["download-checksum"]],
    ["a variable URL", ['curl -fsSLO "$URL"'], ["download-retry", "download-checksum"]],
    ["a variable URL and wget", ['wget -q "$URL"'], ["download-checksum"]],
    ["an expression as its URL", [`curl --retry 5 -O \${{ inputs.url }}`], ["download-checksum"]],
    ["`>>`", ["curl --retry 5 https://example.com/tool >> tool"], ["download-checksum"]],
    ["`1>`", ["curl --retry 5 https://example.com/tool 1> tool"], ["download-checksum"]],
    ["a pipe through base64", ["curl --retry 5 https://example.com/a | base64 -d | sh"], ["download-checksum"]],
    [
      "the retry of another command",
      ["curl https://example.com/a | xargs curl --retry 5 | sh"],
      ["download-retry", "download-checksum"],
    ],
    ["a pipe to sudo with options", ["curl --retry 5 https://example.com/a | sudo -E bash -"], ["download-checksum"]],
    ["a pipe to sudo as a user", ["curl --retry 5 https://example.com/a | sudo -u root bash"], ["download-checksum"]],
    ["a pipe to a shell's path", ["curl --retry 5 https://example.com/a | /bin/sh"], ["download-checksum"]],
    [
      "a pipe to env without a variable",
      ["curl --retry 5 https://example.com/a | env -i -u A B=1 sh"],
      ["download-checksum"],
    ],
    ["a pipe to env", ["curl --retry 5 https://example.com/a | env FOO=1 sh"], ["download-checksum"]],
    ["eval", ['eval "$(curl --retry 5 https://example.com/a)"'], ["download-checksum"]],
    ["a shell with options", ['sh -eu -c "$(curl --retry 5 https://example.com/a)"'], ["download-checksum"]],
    ["wget's timeout", ["wget -T 30 https://example.com/tool.tgz"], ["download-checksum"]],
  ])("reports a download with %s", (_, script, rules) => {
    expect(rulesOf(findUnsafeDownloads(step(...script)))).toStrictEqual(rules);
  });

  it("reads a long pipe to env in linear time", () => {
    const script = `curl --retry 5 https://example.com/a |env ${"-u -! ".repeat(40)}`;
    const start = performance.now();
    expect(findUnsafeDownloads(step(script))).toStrictEqual([]);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it.each([
    ["checks its sum", ["curl --retry 5 -o tool.tgz https://example.com/tool.tgz", CHECKED]],
    ["checks its sum on the same line", [`curl --retry 5 -o tool.tgz https://example.com/tool.tgz && ${CHECKED}`]],
    [
      "checks its sum from a heredoc",
      ["curl --retry 5 -o tool.tgz https://example.com/tool.tgz", "sha256sum -c - <<EOF", "$SUM  tool.tgz", "EOF"],
    ],
    [
      "checks a file of sums",
      ["wget https://example.com/tool.tgz https://example.com/b.tgz", "sha256sum --check ./pinned"],
    ],
    [
      "checks its signature",
      ["curl --retry 5 -o tool https://example.com/tool", "gh attestation verify tool --repo a/b"],
    ],
    ["gets the sums themselves", ["curl --retry 5 -O https://example.com/SHA256SUMS"]],
    ["retries with a wrapper", ["retry 5 curl -o tool.tgz https://example.com/tool.tgz", CHECKED]],
    ["asks its own server", ["curl --fail --output page.html http://127.0.0.1:3000/health"]],
    ["asks for a status only", ["curl -s -o /dev/null -w '%{http_code}' https://example.com 2>&1"]],
    [
      "calls an API",
      ["curl -o answer -X POST https://example.com/api", "curl https://example.com/v.json | jq -r .version"],
    ],
    ["installs curl", ["apt-get -o Acquire::Retries=3 install -y curl jq"]],
    ["installs wget and more", ['apt-get install -y curl wget "$EXTRA"']],
    ["filters an answer", ['curl -fsSL https://example.com/version | grep -Eo "[0-9.]+"']],
    ["filters an answer into an output", ['curl -fsSL https://example.com/v | jq -r .version > "$GITHUB_OUTPUT"']],
    ["writes an answer to an output", ['curl -fsSL https://example.com/v >> "$GITHUB_OUTPUT"']],
    ["only asks if a file is there", ["wget --spider https://example.com/tool.tgz"]],
    ["posts with wget", ["wget --post-data=a=1 https://example.com/api"]],
    ["checks a file with a variable URL", ['curl --retry 5 -fsSLO "$URL"', CHECKED]],
  ])("accepts a step that %s", (_, script) => {
    expect(findUnsafeDownloads(step(...script))).toStrictEqual([]);
  });

  it.each([
    ["an empty string", `env:\n  A: \${{ github.event_name == 'push' && '' || 'fast' }}`],
    ["false", `env:\n  A: \${{ inputs.fast && false || true }}`],
    ["zero in parentheses", `env:\n  A: \${{ inputs.fast && (0) || 5 }}`],
    ["null over two lines", `env:\n  A: \${{ inputs.fast &&\n    null || 5 }}`],
    ["a condition without braces", "jobs:\n  a:\n    if: github.event_name == 'push' && false || inputs.run"],
    ["a folded condition", "jobs:\n  a:\n    if: >-\n      inputs.skip\n      && false || inputs.run"],
    ["a quoted expression", `env:\n  A: '\${{ inputs.fast && '''' || ''b'' }}'`],
    ["a quoted condition", "jobs:\n  a:\n    if: 'inputs.fast && '''' || inputs.run'"],
  ])("reports a ternary that can't give its middle value: %s", (_, yaml) => {
    expect(rulesOf(findFalsyTernaries(yaml))).toStrictEqual(["falsy-ternary"]);
  });

  it.each([
    ["a middle value that is true", `env:\n  A: \${{ inputs.fast && 'fast' || '' }}`],
    ["a middle value that starts with a quote", `env:\n  A: \${{ inputs.fast && '''a''' || 'b' }}`],
    ["a number that starts with zero", `env:\n  A: \${{ inputs.fast && 0.5 || 1 }}`],
    ["a comment", `env:\n  # \${{ inputs.fast && '' || 'b' }}\n  A: b`],
    ["a shell command", step("test -f a && false || true")],
    ["a quote as the middle value", `env:\n  A: \${{ inputs.fast && '''' || 'b' }}`],
  ])("accepts %s", (_, yaml) => {
    expect(findFalsyTernaries(yaml)).toStrictEqual([]);
  });

  const cancels = (on: string, group: string, cancel = "true", condition = "true"): string =>
    `on: ${on}\nconcurrency:\n  group: ${group}\n  cancel-in-progress: ${cancel}\njobs:\n  a:\n    if: ${condition}\n`;
  const REF = `ci-\${{ github.ref }}`;
  const READY = "github.event.pull_request.draft == false";
  const jobCancels = (group: string, ...job: readonly string[]): string =>
    ["on: pull_request", "jobs:", "  a:", "    concurrency:", `      group: ${group}`, "      cancel-in-progress: true"]
      .concat(job.map((line) => `    ${line}`))
      .join("\n");

  it.each([
    ["one group for all", cancels("pull_request", "ci"), "concurrency-shared"],
    ["one group for each workflow", cancels("[push, pull_request]", `\${{ github.workflow }}`), "concurrency-shared"],
    [
      "an expression that cancels",
      cancels("pull_request", "ci", `\${{ github.event_name == 'pull_request' }}`),
      "concurrency-shared",
    ],
    ["the base branch's ref", cancels("pull_request_target", REF), "concurrency-shared"],
    ["one line", `on: pull_request\nconcurrency: { group: ci, cancel-in-progress: true }\n`, "concurrency-shared"],
    ["a draft in the ready one's group", cancels("pull_request", REF, "true", READY), "concurrency-draft"],
    [
      "a draft that skips a step",
      `${cancels("pull_request", REF)}    steps:\n      - if: ${READY}\n        run: a\n`,
      "concurrency-draft",
    ],
    ["one group for a job", jobCancels("ci"), "concurrency-shared"],
    [
      "one group for a job that also runs on a push",
      jobCancels("ci", "if: github.event_name == 'push' || github.event_name == 'pull_request'"),
      "concurrency-shared",
    ],
    [
      "a draft that skips a step of a job with a group",
      jobCancels(REF, "steps:", `  - if: ${READY}`, "    run: a"),
      "concurrency-draft",
    ],
  ])("reports a run that a pull request can cancel, with %s", (_, yaml, rule) => {
    expect(rulesOf(findUnsafeCancel(yaml))).toStrictEqual([rule]);
  });

  it.each([
    ["the ref in its group", cancels("pull_request", REF)],
    [
      "the number on pull_request_target",
      cancels("pull_request_target", `ci-\${{ github.event.pull_request.number }}`),
    ],
    [
      "the draft flag in its group",
      cancels("pull_request", `${REF}-\${{ github.event.pull_request.draft }}`, "true", READY),
    ],
    ["nothing cancelled", cancels("pull_request", "ci", "false", READY)],
    ["no pull request", cancels("push", "deploy")],
    ["no concurrency", "on: pull_request\njobs:\n  a:\n"],
    ["one line that cancels first", `on: pull_request\nconcurrency: { cancel-in-progress: true, group: ${REF} }\n`],
    [
      "one line with an expression first",
      `on: pull_request\nconcurrency: { cancel-in-progress: \${{ inputs.a || true }}, group: ${REF} }\n`,
    ],
    [
      "the draft flag in a step's variables only",
      `${cancels("pull_request", REF)}    steps:\n      - run: a\n        env:\n          DRAFT: \${{ github.event.pull_request.draft }}\n`,
    ],
    ["the ref in a job's group", jobCancels(REF)],
    ["one group for a job that a pull request skips", jobCancels("deploy", "if: github.ref == 'refs/heads/main'")],
    ["a job with a group that a draft skips", jobCancels(REF, `if: ${READY}`)],
  ])("accepts a workflow with %s", (_, yaml) => {
    expect(findUnsafeCancel(yaml)).toStrictEqual([]);
  });

  it("finds an unsafe download, ternary or cancel in this repository's workflows and templates: none", () => {
    const files = ["../../../github-actions/templates/", "../../../../.github/workflows/"].flatMap((folder) => {
      const path = fileURLToPath(new URL(folder, import.meta.url));
      return readdirSync(path)
        .filter((file) => /\.ya?ml$/.test(file))
        .map((file) => join(path, file));
    });
    expect(files.length).toBeGreaterThan(10);
    const found = files.flatMap((file) => {
      const yaml = readFileSync(file, "utf8");
      return [...findUnsafeDownloads(yaml), ...findFalsyTernaries(yaml), ...findUnsafeCancel(yaml)].map(
        ({ detail }) => `${file}: ${detail}`,
      );
    });
    expect(found).toStrictEqual([]);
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

describe("workflow inputs", () => {
  it.each(["cache", "cache/restore", "cache/save"])("checks actions/%s and its restore prefixes", (action) => {
    const yaml = [
      "jobs:",
      "  test:",
      "    steps:",
      "      - uses: actions/" + action + "@v6",
      "        with:",
      "          key: tools",
      "          restore-keys: |",
      "            tools-",
      `            tools-\${{ runner.arch }}-`,
    ].join("\n");
    const check = (source: string) =>
      checkWorkflowContract(source, { expectedJobs: ["test"], expectedTriggers: [], allowedRunners: [] }).map(
        (v) => v.rule,
      );
    expect(check(yaml)).toStrictEqual(["cache-key-arch", "cache-restore-key-arch"]);
    expect(
      check(
        yaml
          .replace("key: tools", `key: tools-\${{ runner.arch }}`)
          .replace("tools-\n", `tools-\${{ runner.arch }}-\n`),
      ),
    ).toStrictEqual([]);
  });

  it("reads only cache steps and limits a source exemption to one exact path", () => {
    const example = "steps:\n  - run: |\n      uses: actions/cache@v6\n      with:\n        key: example";
    const cache = "steps:\n  - uses: actions/cache/restore@v6\n    with:\n      path: sources\n      key: sources";
    const check = (yaml: string) => workflowContracts(new Map([["orders.yml", yaml]]), "sources");
    expect(check(example)).toStrictEqual([]);
    expect(check(cache)).toStrictEqual([]);
    expect(check(cache.replace("path: sources", "path: |\n        sources\n        bin"))).toHaveLength(1);
  });

  it("checks job overrides, inline permissions and the local workflow it calls", () => {
    const caller = "permissions: read-all\njobs:\n  call:\n    uses: ./.github/workflows/build.yml\n";
    const build = "permissions: {}\njobs:\n  build:\n    permissions:\n      contents: write\n";
    const check = (source: string) =>
      workflowContracts(
        new Map([
          ["ci.yml", source],
          ["build.yml", build],
        ]),
      );
    expect(check(caller)).toMatchObject([{ rule: "caller-permissions" }]);
    expect(check(caller)[0]?.message).toContain("contents: write");
    expect(check(caller + "    permissions: { contents: write }")).toStrictEqual([]);
    expect(check(caller.replace("read-all", "write-all") + "    permissions: {}")).toHaveLength(1);
  });

  it("keeps secret and variable names distinct within one workflow", () => {
    const secret = `env:\n  A: \${{ secrets.ORDERS }}\n`;
    const variable = `  B: \${{ vars.orders }}\n`;
    const check = (source: string) =>
      workflowContracts(
        new Map([
          ["a.yml", secret + source],
          ["b.yml", "env:\n" + variable],
        ]),
      );
    expect(check(variable.replace("vars.orders", "\n    vars.orders\n  "))).toMatchObject([
      { rule: "secret-variable" },
    ]);
    expect(check(variable)).toMatchObject([{ rule: "secret-variable" }]);
    expect(check("# " + variable)).toStrictEqual([]);
  });

  it("compares CI install filters with local verification over tracked paths", () => {
    const paths = ["README.md", "src/index.ts", "packages/orders/schema.json"];
    const installed = (path: string) => !path.endsWith(".md");
    const checked = (path: string) => path.endsWith(".ts");
    expect(installFilterDrift(paths, installed, checked)).toStrictEqual(["packages/orders/schema.json"]);
    expect(installFilterDrift(paths, installed, (path) => /\.(ts|json)$/.test(path))).toStrictEqual([]);
    expect(() => installFilterDrift([], installed, checked)).toThrow(/paths/);
  });

  it("runs online audits on ARM with the kit settings", () => {
    const file = new URL("../../../github-actions/templates/security.yml", import.meta.url);
    const text = readFileSync(file, "utf8");
    expect(text).toContain("runs-on: ubuntu-24.04-arm");
    expect(text).toMatch(/zizmor --config zizmor.yml --persona=auditor --no-ignores/);
  });
});
