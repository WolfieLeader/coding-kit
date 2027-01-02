// Counts what a repository wants less of, such as suppressions, in the files that a branch touches: now, and where the
// branch started. It fails when a count went up, so 3 -> 3 and 3 -> 2 pass, and 3 -> 4 and a new file with 1 fail.
// What is in the other files stops nobody, so a repository can take a strict rule before all its old code is fixed.
//
// A count is the sum over those files, so code can move from one of them to another, and a file can be split.
//
// It reads text, and no syntax: a suppression inside a template string counts too.
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  closeSync,
  constants,
  copyFileSync,
  existsSync,
  fstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

interface Change {
  /** Its path where the branch started. A new file has none. */
  readonly from?: string;
  /** Its path now. A deleted file has none. */
  readonly file?: string;
}

/** How often each metric is in a file, by the file's path below the repository. */
type Counts = ReadonlyMap<string, ReadonlyMap<string, number>>;

interface Total {
  readonly metric: string;
  readonly base: number;
  readonly head: number;
  readonly delta: number;
}

interface Row extends Total {
  readonly file: string;
  /** The name that the branch took from it. */
  readonly from?: string;
}

interface Comparison {
  readonly totals: readonly Total[];
  /** The files that have more, of a metric whose total went up. */
  readonly regressions: readonly Row[];
  /** The files that have more, where the other files gave up as many. */
  readonly moved: readonly Row[];
  readonly improvements: readonly Row[];
}

export interface RatchetAnswer {
  /** 0: no count went up, or it is a trial. 1: one did. 2: it could not compare. */
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

const total = (metric: string, base: number, head: number): Total => ({ metric, base, head, delta: head - base });

function compare(changes: readonly Change[], before: Counts, after: Counts): Comparison {
  const rows = changes.flatMap(({ from, file }): readonly Row[] => {
    const was = before.get(from ?? "") ?? new Map<string, number>();
    const is = after.get(file ?? "") ?? new Map<string, number>();
    const name = {
      file: file ?? from ?? "",
      ...(from === undefined || file === undefined || from === file ? {} : { from }),
    };
    return [...new Set([...was.keys(), ...is.keys()])].map((metric) => ({
      ...name,
      ...total(metric, was.get(metric) ?? 0, is.get(metric) ?? 0),
    }));
  });
  const totals = [...Map.groupBy(rows, ({ metric }) => metric)]
    .map(([metric, of]) =>
      total(
        metric,
        of.reduce((sum, { base }) => sum + base, 0),
        of.reduce((sum, { head }) => sum + head, 0),
      ),
    )
    .toSorted((a, b) => a.metric.localeCompare(b.metric));
  const up = new Set(totals.filter(({ delta }) => delta > 0).map(({ metric }) => metric));
  const more = rows.filter(({ delta }) => delta > 0);
  return {
    totals,
    regressions: more.filter(({ metric }) => up.has(metric)),
    moved: more.filter(({ metric }) => !up.has(metric)),
    improvements: rows.filter(({ delta }) => delta < 0),
  };
}

/** A new one starts with a comment that turns every rule off, or holds the mistakes that a test looks for. */
const NOT_OURS_PATTERNS: readonly RegExp[] = [
  /(?:^|\/)(?:node_modules|vendor|third_party|generated|__generated__|gen|dist|fixtures?|testdata)\//,
  /\.(?:generated|gen|g|pb|min)\.[^./]+$/,
];
const isNotOurs = (file: string): boolean => NOT_OURS_PATTERNS.some((re) => re.test(file));

/** Where a comment starts, by the files that have such comments. After a quote it is text, and after a `:` an address. */
const COMMENTS: readonly (readonly [files: RegExp, start: string])[] = [
  [
    /\.(?:[cm]?[jt]sx?|vue|svelte|astro|s?css|less|go|rs|swift|kts?|java|cs|c|cc|cpp|h|hpp|php|dart|proto|blood)$/,
    String.raw`(?<!["'\`:])(?:\/\/|\/\*)`,
  ],
  [
    /\.(?:pyi?|rb|sh|bash|zsh|ya?ml|toml|tf|hcl)$|(?:^|\/)(?:(?:[^/]+\.)?Dockerfile|Dockerfile\.[^/]+|Makefile)$/,
    String.raw`(?<!["'\`])#`,
  ],
  [/\.(?:sql|lua)$/, "--"],
  [/\.(?:html?|vue|svelte|astro)$/, "<!--"],
];

/** What turns a check off, at the start of a comment. */
const TURNS_OFF = [
  "(?:oxlint|eslint|stylelint|html-validate|ktlint)-disable",
  "(?:swiftlint|rubocop|gosec):disable",
  "pylint: ?(?:disable|skip-file)",
  "(?:shellcheck|yamllint) disable",
  "@ts-(?:expect-error|ignore|nocheck)",
  "(?:type|ty|pyright|mypy|zizmor|trivy|tfsec): ?ignore",
  "(?:biome|tflint|squawk|deno-lint)-ignore",
  "hadolint (?:global )?ignore",
  "(?:(?:ruff|flake8): ?)?(?i:noqa)",
  "ruff: ?(?:ignore|file-ignore|disable)",
  "nolint",
  "NOLINT(?:NEXTLINE|BEGIN)?",
  "#?nosec",
  "nosem(?:grep)?",
  "noinspection",
].join("|");

type Pattern = readonly [files: RegExp, found: RegExp];

const SUPPRESSIONS: readonly Pattern[] = [
  ...COMMENTS.map(([files, start]): Pattern => [files, new RegExp(String.raw`${start}[\s[]*(?:${TURNS_OFF})\b`, "g")]),
  [/\.rs$/, /#!?\[(?:allow|expect)\(/g],
  [/\.(?:kts?|java)$/, /@(?:file:)?Suppress(?:Warnings|Lint)?\s*\(/g],
  [/\.cs$/, /#pragma warning disable\b|\[(?:\w+: ?)?SuppressMessage\(/g],
];

/** What stands before it in a path or a glob, such as `src/*.ts` and `a.md#b`. In HTML, text can stand before a comment. */
const IN_PATH = String.raw`(?<![\w.*@~}\]])`;
/** Where a comment starts in a line. The lines of a block comment start with a star. */
const IN_COMMENT = COMMENTS.map(([files, start]): Pattern => {
  const own = start === "<!--" ? start : `${IN_PATH}${start}`;
  return [files, new RegExp(String.raw`${own}|^[ \t]*\*`)];
});
const MARKER = /\b(?:TODO|FIXME)\b/;

/** The lines that have one in a comment. One pattern for both would take minutes on the long lines of a bundle. */
function countMarkers(file: string, text: string): number {
  const starts = IN_COMMENT.filter(([files]) => !isNotOurs(file) && files.test(file));
  return text.split("\n").filter((line) =>
    starts.some(([, start]) => {
      const at = line.search(start);
      return at !== -1 && MARKER.test(line.slice(at));
    }),
  ).length;
}

/** There, `@ts-expect-error` is no way around the compiler: it asserts that code doesn't compile. */
const TEST_FILE_PATTERNS: readonly RegExp[] = [/(?:^|\/)__tests__\//, /\.(?:test|spec|test-d)\.[cm]?tsx?$/];
const isTestFile = (file: string): boolean => TEST_FILE_PATTERNS.some((re) => re.test(file));

const LINT_CONFIG = /(?:^|\/)\.?(?:oxlint|eslint|biome|htmlvalidate)[^/]*\.(?:jsonc?|[cm]?[jt]s)$/;

function count(patterns: readonly Pattern[], file: string, text: string): number {
  if (isNotOurs(file)) return 0;
  return patterns
    .filter(([files]) => files.test(file))
    .reduce((sum, [, found]) => sum + (text.match(found)?.length ?? 0), 0);
}

const METRICS: ReadonlyMap<string, (file: string, text: string) => number> = new Map([
  [
    "suppressions",
    (file, text) => count(SUPPRESSIONS, file, isTestFile(file) ? text.replaceAll("@ts-expect-error", "") : text),
  ],
  ["todos", countMarkers],
  ["overrides", (file, text) => count([[LINT_CONFIG, /:\s*(?:\[\s*)?["'](?:off|allow)["']/g]], file, text)],
]);
/** A rule that a config turns off can say why there, and a first config has many. So a project asks for `overrides`. */
const DEFAULT_METRICS = ["suppressions", "todos"];

const USAGE = "[--base <ref>] [--metrics <names>] [--command <linter>] [--config <file>]... [--shadow] [--json]";

const HELP = `
Counts in the files that this branch touches, now and where it started, and fails when a count went up.

  --base <ref>        the branch that this one merges into: $VERIFY_BASE, or else origin/main
  --metrics <names>   what to count, with commas: ${[...METRICS.keys()].join(", ")}
                      (${DEFAULT_METRICS.join(" and ")}, unless you name others or a command)
  --command <linter>  a linter to count each rule of. It runs without a shell, in the root of the repository and in a
                      copy of the files where the branch started, and prints the JSON of Oxlint, Ruff or
                      golangci-lint, or a map of your own: { "src/a.ts": { "no-console": 2 } }
  --config <file>     a file that the command reads, such as its config, and none that it checks. Name it from the root
                      of the repository. Both runs get the one of this branch, so a rule that you turn on counts its
                      old findings on both sides. Repeat it for more files
  --shadow            a trial: reports what went up, and exits 0
  --json              prints JSON

A count is the sum over those files. So code can move between them, and a file that you delete or clean up makes room
for as many in another. A comment counts once, also when you add a rule to it or make it turn all of them off.

It exits with 1 when a count went up, and with 2 when it could not compare.
`;

export const ratchetUsage = (name: string): string => `usage: ${name} ${USAGE}`;

type Env = Readonly<Record<string, string | undefined>>;

interface Repo {
  readonly root: string;
  readonly env: Env;
}

const MAX_OUTPUT = 256 * 1024 * 1024;

function git({ root, env }: Repo, args: readonly string[], input = ""): string {
  const res = spawnSync("git", args, { cwd: root, env, input, encoding: "utf8", maxBuffer: MAX_OUTPUT });
  if (res.status !== 0) throw new Error(res.error?.message ?? res.stderr.trim());
  return res.stdout;
}

const names = (output: string): readonly string[] => output.split("\0").filter((name) => name !== "");

/** What the branch touches, with the files that aren't committed yet. A renamed file is one change. */
function changesSince(repo: Repo, base: string): readonly Change[] {
  // `-l0`: a branch that moves thousands of files has no limit after which each of them is a new one.
  const diff = names(git(repo, ["diff", "--name-status", "-z", "--find-renames", "-l0", "--no-relative", base]));
  const changes: Change[] = [];
  for (let i = 0; i < diff.length; i += 2) {
    const status = diff[i] ?? "";
    const file = diff[i + 1] ?? "";
    if (status.startsWith("R")) {
      changes.push({ from: file, file: diff[i + 2] ?? "" });
      i += 1;
    } else {
      changes.push({ ...(status === "A" ? {} : { from: file }), ...(status === "D" ? {} : { file }) });
    }
  }
  const unknown = names(git(repo, ["ls-files", "-z", "--others", "--exclude-standard"]));
  return [...changes, ...unknown.map((file) => ({ file }))];
}

/** Writes the files of a commit to a folder, all of them or the ones you name. Git runs no hook for it. */
function copyCommit(repo: Repo, commit: string, folder: string, files?: readonly string[]): void {
  // With Git LFS, a file stays the pointer that the commit has. CI may have no login to download it with.
  const own = { ...repo, env: { ...repo.env, GIT_INDEX_FILE: `${folder}.index`, GIT_LFS_SKIP_SMUDGE: "1" } };
  git(own, ["read-tree", commit]);
  const which = files === undefined ? ["--all"] : ["-z", "--stdin"];
  git(own, ["checkout-index", "--force", `--prefix=${folder}/`, ...which], files?.join("\0"));
}

/** The installed packages, for the configs and the types that a linter reads. */
function linkPackages(repo: Repo, folder: string): void {
  const ignored = ["ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory"];
  for (const found of names(git(repo, [...ignored, "--", ":(glob)**/node_modules/"]))) {
    const name = path.normalize(found.slice(0, -1));
    if (existsSync(path.dirname(path.join(folder, name)))) {
      symlinkSync(path.join(repo.root, name), path.join(folder, name), "junction");
    }
  }
}

function isBelow(folder: string, file: string): boolean {
  const way = path.relative(folder, file);
  return way.split(path.sep)[0] !== ".." && !path.isAbsolute(way);
}

/** Puts a file of this branch into the copy of the base. Neither its name nor a link that the base had leads out of it. */
function takeFromBranch(root: string, folder: string, file: string): void {
  const source = path.resolve(root, file);
  if (!isBelow(root, source)) throw new Error(`--config ${file} is outside the repository`);
  const target = path.join(folder, path.relative(root, source));
  let parent = path.dirname(target);
  while (!existsSync(parent)) parent = path.dirname(parent);
  if (!isBelow(folder, realpathSync(parent)))
    throw new Error(`--config ${file} is behind a link out of the repository`);
  mkdirSync(path.dirname(target), { recursive: true });
  // It may have been a link, which a copy would write through.
  rmSync(target, { force: true });
  copyFileSync(source, target);
}

function readRegularFile(full: string): string {
  let fd: number | undefined;
  try {
    // A link leads to a file that counts for itself, and a submodule is a folder.
    fd = openSync(full, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    return fstatSync(fd).isFile() ? readFileSync(fd, "utf8") : "";
  } catch {
    return "";
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function countText(folder: string, files: readonly string[], metrics: readonly string[]): Counts {
  return new Map(
    files.map((file) => {
      const text = readRegularFile(path.join(folder, file));
      return [file, new Map(metrics.map((metric) => [metric, METRICS.get(metric)?.(file, text) ?? 0]))];
    }),
  );
}

const field = (value: unknown, name: string): unknown =>
  typeof value === "object" && value !== null && name in value ? Reflect.get(value, name) : undefined;
const entries = (value: unknown): readonly (readonly [string, unknown])[] =>
  typeof value === "object" && value !== null ? Object.entries(value) : [];

interface Finding {
  readonly file: unknown;
  readonly rule: unknown;
  readonly times: unknown;
}

/**
 * Oxlint prints `{ diagnostics }`, golangci-lint `{ Issues }`, and Ruff a list. Anything else is a map, and undefined
 * when it isn't: an error such as `{ "error": "bad config" }` would read as no findings.
 */
function findingsIn(data: object): readonly Finding[] | undefined {
  const wrapper = ["diagnostics", "Issues"].find((name) => name in data);
  const list: unknown = wrapper === undefined ? data : field(data, wrapper);
  if (!Array.isArray(list)) {
    const files = entries(data);
    const isMap = files.every(([, rules]) => typeof rules === "object" && rules !== null && !Array.isArray(rules));
    if (wrapper !== undefined || !isMap) return undefined;
    return files.flatMap(([file, rules]) => entries(rules).map(([rule, times]) => ({ file, rule, times })));
  }
  return list.map((item: unknown) => ({
    file: field(item, "filename") ?? field(field(item, "Pos"), "Filename"),
    // Code that doesn't parse breaks no rule.
    rule: field(item, "code") ?? field(item, "FromLinter") ?? "no rule",
    times: 1,
  }));
}

/** The path of a file below the folder. A linter can print it whole, and through a link such as macOS's `/tmp`. */
function pathBelow(folder: string, file: string): string {
  const full = path.resolve(folder, file);
  const parent = path.dirname(full);
  const real = path.join(existsSync(parent) ? realpathSync(parent) : parent, path.basename(full));
  return path.relative(folder, real).split(path.sep).join("/");
}

function countFindings(repo: Repo, folder: string, command: string): Counts {
  const [program, ...args] = command.split(/\s+/).filter((word) => word !== "");
  if (program === undefined) throw new Error("--command names no program");
  const res = spawnSync(program, args, {
    cwd: folder,
    encoding: "utf8",
    maxBuffer: MAX_OUTPUT,
    env: {
      ...repo.env,
      PATH: [path.join(repo.root, "node_modules/.bin"), repo.env["PATH"]].join(path.delimiter),
      // Else `pnpm exec` installs the packages of the old lockfile, through the link and into the real folder.
      pnpm_config_verify_deps_before_run: "false",
    },
  });
  if (res.error !== undefined) throw new Error(`"${command}" didn't run: ${res.error.message}`);
  const fails = (why: string): Error => {
    const where =
      folder === repo.root
        ? ""
        : " in the files of the base. When this branch adds a file that it reads, pass --config";
    const said = [res.stderr, res.stdout].map((text) => text.trim().slice(0, 2000)).filter(Boolean);
    return new Error([`"${command}" ${why}${where}`, ...said].join("\n"));
  };
  // A linter exits with 1 when it found something.
  if (res.status !== 0 && res.status !== 1) throw fails(`ended with ${String(res.status ?? res.signal)}`);
  let data: unknown;
  try {
    data = JSON.parse(res.stdout);
  } catch {
    throw fails("printed no JSON");
  }
  if (typeof data !== "object" || data === null) throw fails("printed no JSON list or object");

  const findings = findingsIn(data);
  if (findings === undefined) throw fails("printed JSON that isn't the findings of a linter");

  const counts = new Map<string, Map<string, number>>();
  for (const { file, rule, times } of findings) {
    if (typeof file !== "string" || typeof rule !== "string" || typeof times !== "number" || times < 0) {
      throw new Error(`can't read a finding of "${command}": ${JSON.stringify({ file, rule, times })}`);
    }
    const name = pathBelow(folder, file);
    const rules = counts.get(name) ?? new Map<string, number>();
    counts.set(name, rules.set(rule, (rules.get(rule) ?? 0) + times));
  }
  return counts;
}

const merge = (a: Counts, b: Counts | undefined): Counts =>
  new Map([...a].map(([file, metrics]) => [file, new Map([...metrics, ...(b?.get(file) ?? [])])]));

function readOptions(args: readonly string[], env: Env) {
  const { values } = parseArgs({
    args: [...args],
    options: {
      base: { type: "string", default: env["VERIFY_BASE"] ?? "origin/main" },
      metrics: { type: "string" },
      command: { type: "string" },
      config: { type: "string", multiple: true, default: [] },
      shadow: { type: "boolean", default: false },
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const named = values.metrics?.split(",").map((name) => name.trim());
  const wrong = named?.find((name) => !METRICS.has(name));
  if (wrong !== undefined) throw new Error(`"${wrong}" is no metric: name ${[...METRICS.keys()].join(", ")}`);
  if (values.config.length > 0 && values.command === undefined) throw new Error("--config needs --command");
  return { ...values, metrics: named ?? (values.command === undefined ? DEFAULT_METRICS : []) };
}

type Options = ReturnType<typeof readOptions>;

function countBoth(repo: Repo, changes: readonly Change[], base: string, options: Options): Comparison {
  const { metrics, command, config } = options;
  const before = changes.flatMap(({ from }) => from ?? []);
  const after = changes.flatMap(({ file }) => file ?? []);
  const work = realpathSync(mkdtempSync(path.join(tmpdir(), "ratchet-diff-")));
  const old = path.join(work, "base");
  try {
    mkdirSync(old);
    copyCommit(repo, base, old, command === undefined ? before : undefined);
    const was = countText(old, before, metrics);
    const is = countText(repo.root, after, metrics);
    if (command === undefined) return compare(changes, was, is);

    linkPackages(repo, old);
    for (const file of config) takeFromBranch(repo.root, old, file);
    const found = countFindings(repo, repo.root, command);
    return compare(changes, merge(was, countFindings(repo, old, command)), merge(is, found));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** A file's name can hold a line break, and a log reads each line as one of ours. */
const printable = (name: string): string => JSON.stringify(name).slice(1, -1);

const change = ({ metric, base, head, delta }: Total): string =>
  `${metric} ${String(base)} -> ${String(head)} (${delta > 0 ? "+" : ""}${String(delta)})`;

function report({ totals, regressions, moved, improvements }: Comparison, files: number, options: Options): string {
  const say = (word: string, rows: readonly Row[]): readonly string[] =>
    rows.map((row) => {
      const was = row.from === undefined ? "" : ` (was ${printable(row.from)})`;
      return `${word}: ${printable(row.file)}${was}: ${change(row)}`;
    });
  const up = totals.filter(({ delta }) => delta > 0).map(change);
  const verdict =
    up.length === 0
      ? `ratchet-diff: no count went up against ${options.base}. Files that this branch touches: ${String(files)}.`
      : `ratchet-diff: ${up.join(", ")} in the files that this branch touches, against ${options.base}. ${
          options.shadow
            ? "It is a trial, and stops nothing."
            : "Fix the code, or turn the rule off for the file in the linter's config and say why there."
        }`;
  const lines = [
    ...say(options.shadow ? "shadow" : "error", regressions),
    ...say("moved", moved),
    ...say("better", improvements),
    verdict,
  ];
  return `${lines.join("\n")}\n`;
}

/** Runs the command that `name` stands for, such as `coding-kit ratchet-diff`, and says what to print. */
export function ratchetDiff(
  name: string,
  args: readonly string[],
  { cwd, env }: { readonly cwd: string; readonly env: Env },
): RatchetAnswer {
  try {
    const options = readOptions(args, env);
    if (options.help) return { code: 0, stdout: `${ratchetUsage(name)}\n${HELP}`, stderr: "" };

    const repo = { root: git({ root: cwd, env }, ["rev-parse", "--show-toplevel"]).trimEnd(), env };
    const base = mergeBase(repo, options.base);
    const changes = changesSince(repo, base);
    const comparison = countBoth(repo, changes, base, options);
    const isWorse = comparison.regressions.length > 0;

    const text = report(comparison, changes.length, options);
    const summary = env["GITHUB_STEP_SUMMARY"];
    if (summary !== undefined && isWorse) {
      appendFileSync(summary, `### Ratchet${options.shadow ? " (shadow)" : ""}\n\n\`\`\`text\n${text}\`\`\`\n`);
    }
    const answer = { ok: !isWorse, shadow: options.shadow, base, files: changes.length, ...comparison };
    return {
      code: isWorse && !options.shadow ? 1 : 0,
      stdout: options.json ? `${JSON.stringify(answer)}\n` : text,
      stderr: "",
    };
  } catch (error: unknown) {
    return { code: 2, stdout: "", stderr: `${name}: ${error instanceof Error ? error.message : String(error)}\n` };
  }
}

function mergeBase(repo: Repo, ref: string): string {
  try {
    return git(repo, ["merge-base", "--end-of-options", ref, "HEAD"]).trim();
  } catch (error: unknown) {
    throw new Error(`no commit in common with ${ref}: fetch it, or name another one with --base`, { cause: error });
  }
}

if (import.meta.main) {
  const { argv, env } = process;
  const run = { cwd: process.cwd(), env };
  const { code, stdout, stderr } = ratchetDiff("node scripts/ratchet-diff.ts", argv.slice(2), run);
  process.stdout.write(stdout);
  process.stderr.write(stderr);
  process.exitCode = code;
}
