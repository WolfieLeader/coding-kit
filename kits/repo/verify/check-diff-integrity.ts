import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import process from "node:process";
import { parseArgs } from "node:util";

import { LOCKED_DISABLE_RULES } from "./verify.ts";

/**
 * Reads the branch's diff for the ways a check can pass without the code being right.
 *
 *   node scripts/check-diff-integrity.ts [--full] [base]
 *
 * With `--full`, a computer that has no commit in common with the base gets the checks that need none.
 *
 * It stops four things: a strict compiler option turned off with no reason, an html-validate rule turned
 * off the same way, a lint baseline that grows, and a merge that isn't finished, which no other check
 * sees in a Markdown file. The rest is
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
    String.raw`^\.github/(?:workflows|actions|scripts|rulesets)/`,
    String.raw`^\.(?:githooks|husky)/`,
    String.raw`^scripts/(?:verify|verify-cli|verify-tla|feature-map|suite-lock|code-shape|ratchet-diff|signoff|install-blood|install-rust|check-[^/]+)\.(?:[cm]?[tj]s|sh)$`,
    String.raw`^scripts/file-size-exceptions\.txt$`,
    // Where the kit keeps them: a link such as `.githooks` runs them from here.
    String.raw`^kits/repo/(?:claude|githooks|verify)/`,
    String.raw`(?:^|/)\.claude/(?:settings\.json$|hooks/)`,
    String.raw`(?:^|/)\.(?:mcp|coding-kit)\.json$`,
    String.raw`(?:^|/)(?:AGENTS|CLAUDE|REVIEW)\.md$`,
    String.raw`(?:^|/)CODEOWNERS$`,
    String.raw`(?:^|/)\.gitattributes$`,
    String.raw`(?:^|/)(?:oxlint|eslint|vitest|playwright|stylelint|knip)(?:\.config)?\.[cm]?[tj]sx?$`,
    String.raw`(?:^|/)(?:\.oxlintrc|biome|blood-lint|knip|turbo|\.htmlvalidate)\.jsonc?$`,
    String.raw`(?:^|/)\.htmlvalidate(?:\.config)?\.[cm]?[tj]sx?$`,
    String.raw`(?:^|/)\.stylelintrc(?:\.(?:jsonc?|ya?ml|[cm]?[tj]s))?$`,
    // Its scripts are what `verify` runs, and its overrides what gets installed.
    String.raw`(?:^|/)package\.json$`,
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
    String.raw`(?:^|/)(?:pnpm-workspace\.yaml|\.npmrc)$`,
    String.raw`(?:^|/)(?:\.semgrepignore|[._]?typos\.toml|\.?lychee\.toml)$`,
    String.raw`(?:^|/)tools/tools\.tsv$`,
    String.raw`(?:^|/)(?:\.?betterleaks\.toml|\.betterleaksignore)$`,
    String.raw`(?:^|/)oxlint-suppressions\.json$`,
  ].join("|"),
);

const STRICT_OPTIONS = new Set([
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
]);
/** A string, a comment, a bracket or another sign, or a value. */
const JSONC_TOKEN_RE = /"(?:[^"\\\n]|\\.)*"|\/\/.*|\/\*[\s\S]*?(?:\*\/|$)|[{}[\]:,]|[^\s"{}[\]:,/]+/g;
/** Also what a shared package of them holds, such as `packages/typescript-config/base.json`. */
const TSCONFIG_RE = /(?:^|\/)(?:tsconfig[^/]*|(?:tsconfig|typescript-config)\/[^/]+)\.json$/;

/** Ten letters and two words, as the reason of an override in `coding-kit`: `x`, `legacy` and `todo later` say nothing. */
function meaningful(comment: string): string | undefined {
  const reason = comment.replace(/^\/[/*]+|\*+\/$/g, "").trim();
  // Chinese and others put no space between words.
  const words = reason
    .toLowerCase()
    .match(/[\p{sc=Han}\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}\p{sc=Thai}]|\p{L}[\p{L}\p{M}\p{N}'-]*/gu);
  const isLong = reason.length >= 10 || /[\p{sc=Han}\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}]{4}/u.test(reason);
  return isLong && new Set(words).size > 1 ? reason : undefined;
}

/** The name in a JSON string, which can spell a letter as `\u0073`. */
function nameOf(token: string): string {
  try {
    return String(JSON.parse(token));
  } catch {
    return token;
  }
}

type StrictOption = { readonly option: string; readonly isOn: boolean; readonly reason: string | undefined };

/** Each strict option that a tsconfig sets, by its path in the file, with the comment beside its value. */
function strictOptions(text: string): Map<string, StrictOption> {
  const tokens = [...text.matchAll(JSONC_TOKEN_RE)].map(({ 0: token, index }) => ({ token, index }));
  const isComment = (token: string): boolean => /^\/[/*]/.test(token);
  const code = tokens.filter(({ token }) => !isComment(token));
  const found = new Map<string, StrictOption>();
  const path: string[] = [];
  let option = "";
  for (const [i, { token, index }] of code.entries()) {
    if (token.startsWith('"') && code[i + 1]?.token === ":") option = nameOf(token);
    else if (token === "{" || token === "[") path.push(option);
    else if (token === "}" || token === "]") path.pop();
    else if (code[i - 1]?.token === ":" && STRICT_OPTIONS.has(option) && (token === "true" || token === "false")) {
      // The comment may stand after the comma. After another option, it is about that one.
      const next = tokens.find((other) => other.index > index && other.token !== ",");
      const isBeside = next !== undefined && isComment(next.token) && !text.slice(index, next.index).includes("\n");
      found.set([...path, option].join("/"), {
        option,
        isOn: token === "true",
        reason: isBeside ? meaningful(next.token) : undefined,
      });
    }
  }
  return found;
}

/** Compares a tsconfig with what it was, since a diff can show a value without its option. */
export function auditStrict(file: string, before: string, after: string): DiffAudit {
  const stops: string[] = [];
  const looks: string[] = [];
  const was = strictOptions(before);
  const is = strictOptions(after);
  for (const [path, { option, isOn, reason }] of is) {
    if (isOn || was.get(path)?.isOn === false) continue;
    if (reason === undefined) stops.push(`${file} turns off "${option}": say why in a comment on that line`);
    else looks.push(`${file} turns off "${option}": ${reason}`);
  }
  const gone = [...was].filter(([path, { isOn }]) => isOn && !is.has(path)).map(([, { option }]) => option);
  if (gone.length > 0) looks.push(`${file} no longer sets ${list(gone)}`);
  return { stops, looks };
}

const SKIP_RE =
  /\b(?:it|test|describe|suite)(?:\.\w+)*\.(?:skip|only|todo|fails|fixme|skipIf|runIf)\b|\b(?:xit|xdescribe|xtest|fit|fdescribe)\s*\(|\bt\.Skip(?:f|Now)?\s*\(|[{,]\s*(?:skip|todo)\s*:\s*true\b|\bctx\.skip\s*\(|^\/\/go:build\s+ignore\b|\bpytest\.(?:mark\.(?:skip|xfail)|skip|xfail|importorskip)|@unittest\.(?:skip|expectedFailure)/;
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

const CONFLICT = "has a conflict marker: finish the merge, or indent it when it is an example";
const CONFLICT_RE = /^\+(?:<{7}|>{7}) \S/;

function parseDiff(diff: string): FileDiff[] {
  const files: FileDiff[] = [];
  for (const line of diff.split("\n")) {
    // The same name twice first: in `a/plan b/x.ts b/plan b/x.ts` the first ` b/` is no second name.
    const [, from, file] =
      /^diff --git "?a\/(.+?)"? "?b\/(\1)"?$/.exec(line) ?? /^diff --git "?a\/(.+?)"? "?b\/(.+?)"?$/.exec(line) ?? [];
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
    .map(({ file }) => `${file} ${CONFLICT}`);
}

const MARKUP_RE = /\.(?:html?|vue|svelte|astro|hbs|njk|liquid|php)$/;
const MARKUP_DISABLE_RE = /<!--\s*\[?html-validate-disable(?:-next|-block)?\b(.*?)-->/g;

/** html-validate reads the brackets as optional, and what follows `--` or `:` as the reason. */
function saysWhy(directive: string): boolean {
  const [rules = "", ...reason] = directive.trim().replace(/\]$/, "").split(/--|:/);
  return rules.trim() !== "" && meaningful(reason.join(" ")) !== undefined;
}

/** The comments that turn an html-validate rule off, or all of them, and don't say why. */
export function auditMarkup(diff: string): readonly string[] {
  return parseDiff(diff)
    .filter(({ file }) => MARKUP_RE.test(file))
    .flatMap(({ file, added }) =>
      added
        .flatMap((line) => [...line.matchAll(MARKUP_DISABLE_RE)])
        .filter(([, directive = ""]) => !saysWhy(directive))
        .map(
          ([comment]) => `${file} turns html-validate off in "${comment}": name the rule, and say why after \` -- \``,
        ),
    );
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

type Counts = ReadonlyMap<string, number>;

/** Adds to `counts` the violations for each rule in Oxlint's `oxlint-suppressions.json`, whose files may move. */
function baselineCounts(text: string, counts: Map<string, number> = new Map()): Counts {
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
  return auditCounts(file, before === undefined ? undefined : baselineCounts(before), baselineCounts(after));
}

/**
 * All the baselines of a repository, by their paths. Once there is one, a new file beside it may only take what the
 * others gave up: in a folder of its own it would silence what the first one refuses.
 */
export function auditBaselines(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
): readonly string[] {
  if (before.size === 0) return [...after].flatMap(([file, text]) => auditBaseline(file, undefined, text));
  const total = (texts: Iterable<string>): Counts => {
    const counts = new Map<string, number>();
    for (const text of texts) baselineCounts(text, counts);
    return counts;
  };
  const kept = new Map([...after].filter(([file]) => before.has(file)));
  const added = new Map([...after].filter(([file]) => !before.has(file)));
  const left = total(kept.values());
  const given = new Map([...total(before.values())].map(([rule, count]) => [rule, count - (left.get(rule) ?? 0)]));
  return [
    ...[...kept].flatMap(([file, text]) => auditBaseline(file, before.get(file), text)),
    ...auditCounts([...added.keys()].join(", "), given, total(added.values())),
  ];
}

function auditCounts(file: string, was: Counts | undefined, is: Counts): readonly string[] {
  return [...is].flatMap(([rule, count]) => {
    if (LOCKED_DISABLE_RULES.includes(rule)) return [`${file} silences ${rule}, which is locked: fix the code`];
    const old = was === undefined ? count : Math.max(0, was.get(rule) ?? 0);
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

const lines = (text: string | undefined): readonly string[] => (text ?? "").split("\n").filter(Boolean);

const BASELINES = "*oxlint-suppressions.json";
const BASELINE_RE = /oxlint-suppressions\.json$/;

/** The baselines that are there now, with their text. */
function currentBaselines(): ReadonlyMap<string, string> {
  const files = lines(git(["ls-files", "--cached", "--others", "--exclude-standard", BASELINES]));
  return new Map(files.filter((file) => existsSync(file)).map((file) => [file, readFileSync(file, "utf8")]));
}

/** Whether this is the first commit, and not one whose parents a shallow clone left out. */
function hasNoPast(): boolean {
  return (
    git(["rev-list", "--count", "HEAD"])?.trim() === "1" &&
    !git(["rev-parse", "--is-shallow-repository"])?.includes("true")
  );
}

/** What a full run can say with nothing to compare: locked rules in a baseline, and merges that aren't finished. */
function auditWithoutBase(ref: string): void {
  console.log(`look: no commit in common with ${ref}, so nothing was compared with it`);
  const conflicts = lines(git(["grep", "--text", "--files-with-matches", "-E", "^(<{7}|>{7}) [^[:space:]]"]));
  const stops = [...conflicts.map((file) => `${file} ${CONFLICT}`), ...auditBaselines(new Map(), currentBaselines())];
  for (const stop of stops) console.error(`error: ${stop}`);
  if (stops.length > 0) process.exit(1);
}

function main(): void {
  const { values, positionals } = parseArgs({ options: { full: { type: "boolean" } }, allowPositionals: true });
  const ref = positionals[0] ?? process.env["VERIFY_BASE"] ?? "origin/main";
  const base = git(["merge-base", ref, "HEAD"])?.trim();
  // CI decides what merges, so there a checkout that is too shallow fails below.
  if (base === undefined && values.full === true && (process.env["CI"] === undefined || hasNoPast())) {
    auditWithoutBase(ref);
    return;
  }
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
  const before = lines(git(["ls-tree", "-r", "--name-only", base])).filter((file) => BASELINE_RE.test(file));
  const old = new Map(before.map((file) => [file, git(["show", `${base}:${file}`]) ?? "{}"]));
  stops.push(...auditConflicts(diff), ...auditMarkup(diff), ...auditBaselines(old, currentBaselines()));

  for (const look of looks) console.log(`look: ${look}`);
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (summary !== undefined && looks.length > 0) {
    appendFileSync(summary, `### For the reviewer\n\n${looks.map((look) => `- [ ] ${look}\n`).join("")}`);
  }
  for (const stop of stops) console.error(`error: ${stop}`);
  if (stops.length > 0) process.exit(1);
}

if (import.meta.main) {
  main();
}
