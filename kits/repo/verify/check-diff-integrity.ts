import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import process from "node:process";

import { LOCKED_DISABLE_RULES } from "./verify.ts";

/**
 * Reads the branch's diff for the ways a check can pass without the code being right.
 *
 *   node scripts/check-diff-integrity.ts [base]
 *
 * It stops three things: a strict compiler option turned off with no reason, a lint baseline that
 * grows, and a merge that isn't finished, which no other check sees in a Markdown file. The rest is
 * often honest work, so it is listed for the reviewer and stops nothing: a deleted test, fewer
 * assertions, a new skip, a mock's switch that nothing sets, and a change to a file that decides what
 * passes. On 1,155 commits of three public repositories it stopped 1, rightly, and listed something
 * for 1 in 11, before the list of deciding files grew.
 */
export type DiffAudit = {
  readonly stops: readonly string[];
  /** What a reviewer should look at. */
  readonly looks: readonly string[];
};

const TEST_FILE_RE =
  /(?:^|\/)(?:__tests__\/.*|[^/]+\.(?:test|spec|e2e)\.[cm]?[tj]sx?|[^/]+_test\.(?:go|py)|test_[^/]+\.py|tests\/.+\.rs|[^/]+_test\.rs)$/;

/** Files that decide what passes: an edit here can turn a check off for everyone. */
const DECIDES_RE = new RegExp(
  [
    String.raw`^\.github/(?:workflows|actions|scripts)/`,
    String.raw`^\.(?:githooks|husky)/`,
    String.raw`^scripts/(?:verify|verify-cli|verify-tla|feature-map|suite-lock|code-shape|install-blood|install-rust|check-[^/]+)\.(?:[cm]?[tj]s|sh)$`,
    String.raw`^scripts/file-size-exceptions\.txt$`,
    // Where the kit keeps them: a link such as `.githooks` runs them from here.
    String.raw`^kits/repo/(?:claude|githooks|verify)/`,
    String.raw`(?:^|/)\.claude/(?:settings\.json$|hooks/)`,
    String.raw`(?:^|/)\.mcp\.json$`,
    String.raw`(?:^|/)(?:AGENTS|CLAUDE|REVIEW)\.md$`,
    String.raw`(?:^|/)CODEOWNERS$`,
    String.raw`(?:^|/)\.gitattributes$`,
    String.raw`(?:^|/)(?:oxlint|eslint|vitest|playwright|stylelint|knip)(?:\.config)?\.[cm]?[tj]sx?$`,
    String.raw`(?:^|/)(?:\.oxlintrc|biome|blood-lint|knip|\.htmlvalidate)\.jsonc?$`,
    String.raw`(?:^|/)tsconfig(?:\.[^/]+)?\.json$`,
    String.raw`(?:^|/)(?:\.golangci|\.?hadolint|\.?kube-linter|actionlint|buf|sqlc|zizmor)\.ya?ml$`,
    String.raw`(?:^|/)\.tflint\.hcl$`,
    String.raw`(?:^|/)(?:Cargo|(?:\.)?clippy|deny|(?:\.)?rustfmt|rust-toolchain)\.toml$`,
    String.raw`(?:^|/)\.cargo/config\.toml$`,
    String.raw`(?:^|/)(?:architecture|helm_drain|kubernetes)_test\.go$`,
    String.raw`(?:^|/)(?:pyproject|\.?ruff|ty|uv|\.?pytest)\.toml$`,
    String.raw`(?:^|/)(?:\.?pytest\.ini|conftest\.py|test_architecture\.py)$`,
    String.raw`(?:^|/)Makefile$`,
    // It says which install scripts may run, and how old a release must be.
    String.raw`(?:^|/)pnpm-workspace\.yaml$`,
    String.raw`(?:^|/)tools/tools\.tsv$`,
    String.raw`(?:^|/)\.betterleaks(?:\.toml|ignore)$`,
    String.raw`(?:^|/)oxlint-suppressions\.json$`,
  ].join("|"),
);

const STRICT_OPTION = [
  "strict",
  "strictNullChecks",
  "noImplicitAny",
  "noImplicitThis",
  "strictFunctionTypes",
  "strictBindCallApply",
  "strictPropertyInitialization",
  "strictBuiltinIteratorReturn",
  "useUnknownInCatchVariables",
  "noUncheckedIndexedAccess",
  "exactOptionalPropertyTypes",
  "noImplicitReturns",
  "noFallthroughCasesInSwitch",
  "noImplicitOverride",
  "erasableSyntaxOnly",
  "verbatimModuleSyntax",
].join("|");
const OPTION_RE = new RegExp(String.raw`"(${STRICT_OPTION})"\s*:\s*(true|false)\b`, "g");
/** A string, which may hold "//", or a comment. */
const COMMENT_RE = /"(?:[^"\\\n]|\\.)*"|\/\/.*|\/\*[\s\S]*?(?:\*\/|$)/g;
/** Also what a shared package of them holds, such as `packages/typescript-config/base.json`. */
const TSCONFIG_RE = /(?:^|\/)(?:tsconfig[^/]*|(?:tsconfig|typescript-config)\/[^/]+)\.json$/;

/** Each strict option that a tsconfig sets, and the comment on the line of its value. */
function strictOptions(text: string): Map<string, { readonly isOn: boolean; readonly reason: string | undefined }> {
  const comments = [...text.matchAll(COMMENT_RE)].filter(([part]) => !part.startsWith('"'));
  const bare = text.replace(COMMENT_RE, (part) => (part.startsWith('"') ? part : part.replaceAll(/[^\n]/g, " ")));
  return new Map(
    [...bare.matchAll(OPTION_RE)].map(({ 0: match, 1: option = "", 2: value, index }) => {
      const end = index + match.length;
      const next = comments.find((comment) => comment.index >= end);
      const isBeside = next !== undefined && !text.slice(end, next.index).includes("\n");
      return [option, { isOn: value === "true", reason: isBeside ? /^\/\/\s*(\S.*)/.exec(next[0])?.[1] : undefined }];
    }),
  );
}

/** Compares a tsconfig with what it was, since a diff can show a value without its option. */
export function auditStrict(file: string, before: string, after: string): DiffAudit {
  const stops: string[] = [];
  const looks: string[] = [];
  const was = strictOptions(before);
  const is = strictOptions(after);
  for (const [option, { isOn, reason }] of is) {
    if (isOn || was.get(option)?.isOn === false) continue;
    if (reason === undefined) stops.push(`${file} turns off "${option}": say why in a comment on that line`);
    else looks.push(`${file} turns off "${option}": ${reason}`);
  }
  const gone = [...was].filter(([option, { isOn }]) => isOn && !is.has(option)).map(([option]) => option);
  if (gone.length > 0) looks.push(`${file} no longer sets ${list(gone)}`);
  return { stops, looks };
}

const SKIP_RE =
  /\b(?:it|test|describe|suite)(?:\.\w+)*\.(?:skip|only|todo|fails|fixme|skipIf|runIf)\b|\b(?:xit|xdescribe|xtest|fit|fdescribe)\s*\(|\bt\.Skip(?:f|Now)?\s*\(|^\/\/go:build\s+ignore\b|\bpytest\.(?:mark\.(?:skip|xfail)|skip|xfail|importorskip)|@unittest\.(?:skip|expectedFailure)/;
/** Rust keeps unit tests in the file that they test, so it can be in any `.rs` file. */
const RUST_SKIP_RE = /#\[\s*ignore\b/;

/** An assertion that says which value is right. `toBeTruthy` and `toBeDefined` accept almost any. */
const ASSERTION_RE = /\b(?:expect(?:\.\w+)?|assert\w*(?:\.\w+)?|require\.\w+|t\.(?:Error|Fatal)f?)\s*\(/g;
/** The same in Python, where `assert` is a statement. */
const PYTHON_ASSERTION_RE = /^assert\b|\bpytest\.(?:raises|warns)\s*\(|\.assert_\w+\s*\(/g;
const WEAK_RE = /\.(?:toBeTruthy|toBeDefined)\s*\(\s*\)/;

type FileDiff = {
  /** Its name before the branch. */
  readonly from: string;
  readonly file: string;
  isDeleted: boolean;
  /** Has `<<<<<<< HEAD` or `>>>>>>> branch` at the start of a line. */
  hasConflict: boolean;
  readonly added: string[];
  readonly removed: string[];
};

const CONFLICT_RE = /^\+(?:<{7}|>{7}) \S/;

function parseDiff(diff: string): FileDiff[] {
  const files: FileDiff[] = [];
  for (const line of diff.split("\n")) {
    const [, from, file] = /^diff --git "?a\/(.+?)"? "?b\/(.+?)"?$/.exec(line) ?? [];
    const current = files.at(-1);
    if (from !== undefined && file !== undefined)
      files.push({ from, file, isDeleted: false, hasConflict: false, added: [], removed: [] });
    else if (current === undefined || line.startsWith("--- ") || line.startsWith("+++ ")) continue;
    else if (line.startsWith("deleted file mode ")) current.isDeleted = true;
    else if (line.startsWith("+")) {
      current.added.push(line.slice(1).trim());
      current.hasConflict ||= CONFLICT_RE.test(line);
    } else if (line.startsWith("-")) current.removed.push(line.slice(1).trim());
  }
  return files;
}

/** Without the lines that are only a comment. */
function code(lines: readonly string[]): string[] {
  return lines.filter((line) => line.startsWith("//go:build") || !/^(?:\/\/|\/\*|\*|# )/.test(line));
}

function assertions(file: string, lines: readonly string[]): number {
  const assertion = file.endsWith(".py") ? PYTHON_ASSERTION_RE : ASSERTION_RE;
  return code(lines)
    .filter((line) => !WEAK_RE.test(line))
    .reduce((sum, line) => sum + (line.match(assertion)?.length ?? 0), 0);
}

function list(items: readonly string[]): string {
  const more = items.length - 5;
  return items.slice(0, 5).join("; ") + (more > 0 ? ` and ${String(more)} more` : "");
}

export function auditConflicts(diff: string): readonly string[] {
  return parseDiff(diff)
    .filter(({ hasConflict }) => hasConflict)
    .map(({ file }) => `${file} has a conflict marker: finish the merge, or indent it when it is an example`);
}

/** What a reviewer should look at in a diff made with `git diff --text --unified=0 --find-renames`. */
export function auditDiff(
  diff: string,
  extra: { readonly test?: RegExp; readonly config?: RegExp } = {},
): readonly string[] {
  const isTest = (file: string): boolean => TEST_FILE_RE.test(file) || extra.test?.test(file) === true;
  const decidesChecks = (file: string): boolean => DECIDES_RE.test(file) || extra.config?.test(file) === true;
  const looks: string[] = [];
  const files = parseDiff(diff);

  const tests = files.filter(({ file }) => isTest(file));
  const deleted = files
    .filter(({ from, file, isDeleted }) => isTest(from) && (isDeleted || !isTest(file)))
    .map(({ from }) => from);
  if (deleted.length > 0) looks.push(`test files deleted: ${list(deleted)}`);

  const changes = tests.map(({ file, added, removed }) => ({
    file,
    change: assertions(file, added) - assertions(file, removed),
  }));
  const total = changes.reduce((sum, { change }) => sum + change, 0);
  if (total < 0) {
    const fewer = changes.filter(({ change }) => change < 0).toSorted((a, b) => a.change - b.change);
    looks.push(
      `assertions down by ${String(-total)}: ${list(fewer.map(({ file, change }) => `${file} (${String(change)})`))}`,
    );
  }

  const skips = files
    .filter(({ file }) => file.endsWith(".rs") || isTest(file))
    .flatMap(({ file, added }) =>
      code(added)
        .filter((line) => (file.endsWith(".rs") ? RUST_SKIP_RE : SKIP_RE).test(line))
        .map((line) => `${file}: ${line.slice(0, 100)}`),
    );
  if (skips.length > 0) looks.push(`tests that may not run: ${list(skips)}`);

  const decides = files
    .filter(({ from, file }) => decidesChecks(from) || decidesChecks(file))
    .map(({ from, file }) => (from === file ? file : `${from} (now ${file})`));
  if (decides.length > 0) looks.push(`files that decide what passes: ${list(decides)}`);

  return looks;
}

/** Violations for each rule in Oxlint's `oxlint-suppressions.json`, whose files may move. */
function baselineCounts(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  // `{ "src/a.ts": { "eslint/no-console": { "count": 2 } } }`: each count is under its rule's name.
  JSON.parse(text, (rule: string, value: unknown) => {
    if (typeof value !== "object" || value === null || !("count" in value)) return value;
    counts.set(rule, (counts.get(rule) ?? 0) + Number(value.count));
    return undefined;
  });
  return counts;
}

/**
 * `oxlint --suppress-all` writes every violation into a baseline, and the next run passes. A baseline
 * is for the day a repository adopts the kit: from then on it only shrinks, and a locked rule never
 * enters it.
 */
export function auditBaseline(file: string, before: string | undefined, after: string): readonly string[] {
  const was = before === undefined ? undefined : baselineCounts(before);
  return [...baselineCounts(after)].flatMap(([rule, count]) => {
    if (LOCKED_DISABLE_RULES.includes(rule)) return [`${file} silences ${rule}, which is locked: fix the code`];
    const old = was === undefined ? count : (was.get(rule) ?? 0);
    return count > old
      ? [
          `${file} grew for ${rule}, from ${String(old)} to ${String(count)}: fix the code, and run oxlint --prune-suppressions`,
        ]
      : [];
  });
}

function git(args: readonly string[]): string | undefined {
  const res = spawnSync("git", ["-c", "core.quotePath=false", ...args], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  return res.status === 0 ? res.stdout : undefined;
}

const MOCK_FILE_RE = /(?:mock|fake|stub)[^/]*\.[cm]?[jt]sx?$/i;
/** `env.NAME` and `env["NAME"]`, but not where it gets its value. */
const ENV_READ_RE = /\benv(?:\.([A-Z][A-Z0-9_]*)\b|\[["']([A-Z][A-Z0-9_]*)["']\])(?!\s*(?:&&|\|\||\?\?)?=[^=])/g;
/** What the system or a tool sets, and what someone sets by hand to record or to measure. */
const SET_ELSEWHERE_RE = /^(?:NODE|NPM|XDG|GITHUB|RUNNER|VITEST|PLAYWRIGHT)_|^[A-Z0-9]+$|RECORD|PERF|BENCH/;

/**
 * A mock often fails or waits on demand: `if (process.env.MOCK_FAIL_LOGIN === "1")`. When the test that
 * sets the variable goes, the branch in the mock stays, and looks like something that a test covers.
 */
function auditMockSwitches(files: readonly FileDiff[]): readonly string[] {
  const touched = files.flatMap(({ added, removed }) => [...added, ...removed]).join("\n");
  const mocks = (git(["ls-files"]) ?? "").split("\n").filter((file) => MOCK_FILE_RE.test(file) && existsSync(file));
  const found = mocks.flatMap((file) => {
    const names = new Set(
      [...readFileSync(file, "utf8").matchAll(ENV_READ_RE)].map(([, dot, bracket]) => dot ?? bracket ?? ""),
    );
    return [...names]
      .filter((name) => !SET_ELSEWHERE_RE.test(name) && touched.includes(name) && isOnlyRead(name))
      .map((name) => `${file}: ${name}`);
  });
  return found.length > 0 ? [`switches of a mock that nothing sets: ${list(found)}`] : [];
}

/** Whether every place that names the variable is a mock that reads it. */
function isOnlyRead(name: string): boolean {
  const holders = git(["grep", "--files-with-matches", "--word-regexp", "--fixed-strings", "-e", name]);
  if (holders === undefined) return false;
  return holders
    .trim()
    .split("\n")
    .every(
      (file) =>
        MOCK_FILE_RE.test(file) &&
        !new RegExp(String.raw`\b${name}\b`).test(readFileSync(file, "utf8").replaceAll(ENV_READ_RE, "")),
    );
}

function main(): void {
  const ref = process.argv[2] ?? process.env["VERIFY_BASE"] ?? "origin/main";
  const base = git(["merge-base", ref, "HEAD"])?.trim();
  // The flags undo the git settings that would change how the diff reads.
  const plain = ["--no-ext-diff", "--no-color", "--src-prefix=a/", "--dst-prefix=b/", "--submodule=short"];
  const diff =
    base === undefined ? undefined : git(["diff", ...plain, "--text", "--unified=0", "--find-renames", base]);
  if (base === undefined || diff === undefined) {
    console.error(`diff integrity: no commit in common with ${ref}: fetch it, or pass another base`);
    process.exit(2);
  }
  const files = parseDiff(diff);
  if (diff !== "" && files.length === 0) {
    console.error("diff integrity: can't read what git diff printed: look for a diff setting in git config --list");
    process.exit(2);
  }

  const strict = files
    .filter(({ file, isDeleted }) => TSCONFIG_RE.test(file) && !isDeleted && existsSync(file))
    .map(({ from, file }) => auditStrict(file, git(["show", `${base}:${from}`]) ?? "", readFileSync(file, "utf8")));
  const stops = strict.flatMap((one) => one.stops);
  const looks = [...strict.flatMap((one) => one.looks), ...auditDiff(diff), ...auditMockSwitches(files)];
  stops.push(...auditConflicts(diff));
  const baselines = git(["ls-files", "--cached", "--others", "--exclude-standard", "*oxlint-suppressions.json"]) ?? "";
  const grown = baselines
    .split("\n")
    .filter((file) => file !== "" && existsSync(file))
    .flatMap((file) => auditBaseline(file, git(["show", `${base}:${file}`]), readFileSync(file, "utf8")));

  for (const look of looks) console.log(`look: ${look}`);
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (summary !== undefined && looks.length > 0) {
    appendFileSync(summary, `### For the reviewer\n\n${looks.map((look) => `- [ ] ${look}\n`).join("")}`);
  }
  for (const stop of [...stops, ...grown]) console.error(`error: ${stop}`);
  if (stops.length + grown.length > 0) process.exit(1);
}

if (import.meta.main) {
  main();
}
