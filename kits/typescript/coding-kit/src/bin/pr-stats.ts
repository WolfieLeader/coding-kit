import { parseArgs } from "node:util";

/** What a reviewer reads closely, what proves it, and what only tells about it. `app` is everything that isn't the others. */
type Kind = "app" | "docs" | "tests";

interface Lines {
  readonly added: number;
  readonly deleted: number;
}

interface ChangedFile extends Lines {
  readonly path: string;
  readonly kind: Kind;
}

interface PrStatsOptions {
  readonly json?: boolean;
  /** How many added and deleted lines of code one pull request may have before it gets a warning. */
  readonly maxAppLines?: number;
}

const MAX_APP_LINES = 500;
const BLOCKS = 10;
const KINDS = [
  { kind: "app", block: "█" },
  { kind: "tests", block: "▓" },
  { kind: "docs", block: "░" },
] as const;

// `check-pr.ts` of the repo kit, which people copy alone, has the same four. test/pr-stats.test.ts compares them.
const TEST_FOLDER_RE =
  /(?:^|\/)(?:[\w.-]+\.)?(?:tests?|e2e|benches|testdata|fixtures?|__(?:tests|fixtures|mocks|snapshots)__)\//i;
const TEST_FILE_RE =
  /\.(?:test|spec|e2e|test-d)\.[cm]?[jt]sx?$|_tests?\.(?:go|rs|py|rb|exs|dart|blood|cc?|cpp)$|_spec\.rb$|(?:^|\/)(?:test_[^/]+|conftest|tests)\.py$|(?:^|\/)tests?\.(?:rs|go)$|[a-z\d](?:Tests?|Spec)\.(?:cs|java|kts?|swift|php|scala|groovy)$|\.snap$/;
/** A folder of docs, but not a page or a package of the program with that name, such as `src/docs/page.tsx`. */
const DOCS_RE =
  /\.(?:mdx?|markdown|rst|adoc)$|(?:^|\/)(?:LICEN[CS]E|COPYING|NOTICE|CHANGELOG|README|AUTHORS)(?:[-.][\w.-]+)?$|^(?:(?!(?:src|app|lib|internal|pkg|cmd)\/)[^/]+\/)*(?:docs?|documentation|atlases)\//;
/** What a package manager writes. Nobody reads it line by line. */
const LOCKFILE_RE =
  /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|packages\.lock\.json|Package\.resolved|gradle\.lockfile|\.terraform\.lock\.hcl|bun\.lockb|go\.(?:work\.)?sum|[\w-]+\.lock)$/;

function kindOf(path: string): Kind {
  if (TEST_FOLDER_RE.test(path) || TEST_FILE_RE.test(path)) return "tests";
  return DOCS_RE.test(path) || LOCKFILE_RE.test(path) ? "docs" : "app";
}

/** Where a file is now. Git writes a move as `src/{old => new}/a.ts` or `a.ts => b.ts`, and quotes a name with a `"`. */
function currentPath(name: string): string {
  return name
    .replace(/\{[^{}]* => ([^{}]*)\}/, "$1")
    .replace(/^.* => /, "")
    .replace("//", "/")
    .replaceAll(/^"|"$/g, "");
}

function parseNumstat(numstat: string): readonly ChangedFile[] {
  const lines = numstat.split("\n").filter((line) => line !== "");
  return lines.map((line) => {
    // A binary file has `-` for both numbers.
    const [, added, deleted, name] = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line) ?? [];
    if (name === undefined) throw new Error(`this is no line of git diff --numstat: ${line}`);
    const path = currentPath(name);
    return { path, kind: kindOf(path), added: Number(added) || 0, deleted: Number(deleted) || 0 };
  });
}

const churn = ({ added, deleted }: Lines): number => added + deleted;
const byChurn = (a: Lines, b: Lines): number => churn(b) - churn(a);

function sum(files: readonly ChangedFile[], kind: Kind): Lines {
  const lines = { added: 0, deleted: 0 };
  for (const file of files) {
    if (file.kind !== kind) continue;
    lines.added += file.added;
    lines.deleted += file.deleted;
  }
  return lines;
}

const sums = (files: readonly ChangedFile[]): Readonly<Record<Kind, Lines>> => ({
  app: sum(files, "app"),
  tests: sum(files, "tests"),
  docs: sum(files, "docs"),
});

/** Ten blocks by share of lines. Each kind that changed gets one, so that one line of code beside 900 of docs shows. */
function sizeBar(totals: Readonly<Record<Kind, Lines>>): string {
  const all = KINDS.reduce((total, { kind }) => total + churn(totals[kind]), 0);
  if (all === 0) return "";
  const bars = KINDS.map(({ kind, block }) => {
    const lines = churn(totals[kind]);
    return { block, share: (lines / all) * BLOCKS, blocks: Math.min(lines, 1) };
  });
  for (let left = BLOCKS - bars.reduce((total, { blocks }) => total + blocks, 0); left > 0; left -= 1) {
    // The one that is furthest below its share gets the next block.
    const next = bars.reduce((a, b) => (b.share - b.blocks > a.share - a.blocks ? b : a));
    next.blocks += 1;
  }
  return bars.map(({ block, blocks }) => block.repeat(blocks)).join("");
}

/** The first two folders, such as `apps/web` and `src/billing`. */
const areaOf = (path: string): string => path.split("/").slice(0, -1).slice(0, 2).join("/") || "(root)";

function areasOf(files: readonly ChangedFile[]) {
  return [...Map.groupBy(files, ({ path }) => areaOf(path))]
    .map(([area, own]) => ({ area, ...sums(own), files: own.length }))
    .toSorted((a, b) => byChurn(a.app, b.app) || byChurn(a.tests, b.tests) || byChurn(a.docs, b.docs));
}

/** The one to three files that changed most, among the code when there is any. */
function readFirst(files: readonly ChangedFile[]): readonly ChangedFile[] {
  const kind = (["app", "docs", "tests"] as const).find((one) => files.some((file) => file.kind === one));
  return files
    .filter((file) => file.kind === kind)
    .toSorted(byChurn)
    .slice(0, 3);
}

const signed = ({ added, deleted }: Lines): string => `+${String(added)} / -${String(deleted)}`;

/** The size part of a pull request's description, or the same as JSON, from what `git diff --numstat` prints. */
export function formatPrStats(
  numstat: string,
  { json = false, maxAppLines = MAX_APP_LINES }: PrStatsOptions = {},
): string {
  const files = parseNumstat(numstat);
  const totals = sums(files);
  const bar = sizeBar(totals);
  const areas = areasOf(files);
  const read = readFirst(files).map(({ path, added, deleted }) => ({ path, added, deleted }));
  const appLines = churn(totals.app);
  const isTooLarge = appLines > maxAppLines;
  if (json) {
    return JSON.stringify({ ...totals, files: files.length, bar, areas, read, maxAppLines, isTooLarge }, null, 2);
  }
  if (files.length === 0) return "**Size:** no changes";

  const sizes = KINDS.map(({ kind, block }) => `${block} ${kind} ${signed(totals[kind])}`);
  const count = files.length === 1 ? "1 file" : `${String(files.length)} files`;
  const cell = (lines: Lines): string => (churn(lines) === 0 ? "0" : signed(lines));
  return [
    `**Size:** ${bar === "" ? "" : `\`${bar}\` `}${[...sizes, count].join(" · ")}`,
    "",
    "| Area | App | Tests | Docs | Files |",
    "| --- | --- | --- | --- | --- |",
    ...areas.map(
      ({ area, app, tests, docs, files: own }) =>
        `| \`${area}\` | ${cell(app)} | ${cell(tests)} | ${cell(docs)} | ${String(own)} |`,
    ),
    "",
    `**Read:** ${read.map((file) => `\`${file.path}\` (${signed(file)})`).join(", ")}`,
    ...(isTooLarge
      ? [
          "",
          `**Warning:** ${String(appLines)} app lines changed, and ${String(maxAppLines)} is the limit. Split this pull request, or say here why it is one.`,
        ]
      : []),
  ].join("\n");
}

export const PR_STATS_USAGE = "usage: coding-kit pr-stats [--base <ref>] [--json] [--max-app-lines <n>]";

/** Refuses what would compare nothing, or have no limit, and pass: `...HEAD` is HEAD with itself. */
export function readPrStatsArgs(args: readonly string[]) {
  const { values } = parseArgs({
    args: [...args],
    options: {
      base: { type: "string", default: "origin/main" },
      json: { type: "boolean", default: false },
      "max-app-lines": { type: "string", default: String(MAX_APP_LINES) },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const { base, json, help, "max-app-lines": limit } = values;
  if (base === "") throw new Error("--base is empty");
  if (!/^\d+$/.test(limit)) throw new Error(`--max-app-lines takes a number, and got "${limit}"`);
  return { base, json, maxAppLines: Number(limit), help };
}
