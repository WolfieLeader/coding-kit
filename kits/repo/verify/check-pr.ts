import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

/**
 * Checks a pull request's title and size, and writes the first draft of a release's description:
 *
 *     node scripts/check-pr.ts --title="$PR_TITLE"                     # one scope, and a warning above 500 app lines
 *     node scripts/check-pr.ts --title="$PR_TITLE" --strict-size       # fails above them
 *     node scripts/check-pr.ts --release-brief --base=origin/production --head=origin/main
 *
 * In a workflow, pass the title through `env`, as above: written into the command, it could run code.
 *
 * A line that starts with `Breaking:`, in a commit or in a pull request's description, says what a caller has to change.
 * The release brief collects these lines from the commits. Git doesn't have the descriptions, unless your merges keep
 * them, so give it those as files, with one `--body=<file>` for each.
 *
 * It ends with 1 for a title or a size that fails, and with 2 when it couldn't check.
 */

const MAX_APP_LINES = 500;

/** The types that `githooks/commit-msg` takes. A squash merge makes the title a commit subject. */
export const TYPES = [
  "feat",
  "fix",
  "docs",
  "style",
  "refactor",
  "perf",
  "test",
  "build",
  "ci",
  "chore",
  "revert",
] as const;
const TITLE_RE = new RegExp(String.raw`^(?:(?:${TYPES.join("|")})(?:\([\w./-]+\))?!?: .*\S|(?:Revert|Reapply) ".+")$`);

/** What is wrong with a pull request's title, or undefined. */
export function titleProblem(title: string): string | undefined {
  if (TITLE_RE.test(title)) return undefined;
  if (/^[a-z]+\([^(),]*,[^()]*\)!?:/.test(title))
    return `the title "${title}" names more than one scope: split the pull request, or leave the scope out`;
  return `the title "${title}" is no Conventional Commit: write type(scope): summary, such as fix(api): close the pool. The types are ${TYPES.join(", ")}`;
}

// `coding-kit pr-stats` has the same four, and the tests of that package compare them.
const TEST_FOLDER_RE =
  /(?:^|\/)(?:[\w.-]+\.)?(?:tests?|e2e|benches|testdata|fixtures?|__(?:tests|fixtures|mocks|snapshots)__)\//i;
const TEST_FILE_RE =
  /\.(?:test|spec|e2e|test-d)\.[cm]?[jt]sx?$|_tests?\.(?:go|rs|py|rb|exs|dart|blood|cc?|cpp)$|_spec\.rb$|(?:^|\/)(?:test_[^/]+|conftest|tests)\.py$|(?:^|\/)tests?\.(?:rs|go)$|[a-z\d](?:Tests?|Spec)\.(?:cs|java|kts?|swift|php|scala|groovy)$|\.snap$/;
const DOCS_RE =
  /\.(?:mdx?|markdown|rst|adoc)$|(?:^|\/)(?:LICEN[CS]E|COPYING|NOTICE|CHANGELOG|README|AUTHORS)(?:[-.][\w.-]+)?$|^(?:(?!(?:src|app|lib|internal|pkg|cmd)\/)[^/]+\/)*(?:docs?|documentation|atlases)\//;
const LOCKFILE_RE =
  /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|packages\.lock\.json|Package\.resolved|gradle\.lockfile|\.terraform\.lock\.hcl|bun\.lockb|go\.(?:work\.)?sum|[\w-]+\.lock)$/;
const NOT_APP = [TEST_FOLDER_RE, TEST_FILE_RE, DOCS_RE, LOCKFILE_RE];

interface AppFile {
  readonly path: string;
  /** Added and deleted ones. */
  readonly lines: number;
}

/** The files of `git diff --numstat` that are no test, no docs and no lockfile. */
function appFiles(numstat: string): readonly AppFile[] {
  return numstat
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => {
      const [added, deleted, name = ""] = line.split("\t");
      // Git writes a move as `src/{old => new}/a.ts` or `a.ts => b.ts`, and quotes a name with a `"`.
      const path = name
        .replace(/\{[^{}]* => ([^{}]*)\}/, "$1")
        .replace(/^.* => /, "")
        .replace("//", "/")
        .replaceAll(/^"|"$/g, "");
      // A binary file has `-` for both numbers.
      return { path, lines: (Number(added) || 0) + (Number(deleted) || 0) };
    })
    .filter(({ path }) => !NOT_APP.some((re) => re.test(path)));
}

/** How many lines of code a change adds and deletes, from what `git diff --numstat` prints. */
export function appLines(numstat: string): number {
  return appFiles(numstat).reduce((sum, { lines }) => sum + lines, 0);
}

/**
 * What a commit message or a description says that a caller has to change: each line that starts with `Breaking:` or
 * with the footer of Conventional Commits. A commit with a `!` and no such line gives its subject.
 */
export function breakingLines(text: string): readonly string[] {
  const lines = [...text.matchAll(/^(?:Breaking|BREAKING[ -]CHANGE):[ \t]*(\S.*)$/gm)].map(([, what = ""]) =>
    what.trim(),
  );
  const found = lines.filter((line) => !/^(?:none|no|n\/a)\.?$/i.test(line));
  const subject = /^[a-z]+(?:\([^)]*\))?!: (.+)/.exec(text)?.[1];
  return lines.length === 0 && subject !== undefined ? [subject.trim()] : found;
}

interface Commit {
  readonly sha: string;
  readonly isMerge: boolean;
  readonly message: string;
}

interface Release {
  /** Such as `origin/production..origin/main`. */
  readonly range: string;
  readonly commits: readonly Commit[];
  /** The descriptions of the pull requests in it. */
  readonly bodies: readonly string[];
  readonly numstat: string;
}

const MIGRATION_PATTERNS: readonly RegExp[] = [/(?:^|\/)(?:migrations?|drizzle)\//i, /\.sql$/i];
const INFRA_PATTERNS: readonly RegExp[] = [
  /\.(?:tf|tofu|tfvars)$/,
  /(?:^|\/)(?:infra|terraform|helm|charts|k8s|kubernetes)\//,
  /(?:^|\/)(?:Dockerfile(?:\.[\w-]+)?|[\w-]+\.Dockerfile|(?:docker-)?compose(?:\.[\w-]+)?\.ya?ml|wrangler\.(?:toml|jsonc?))$/,
  /^\.github\/workflows\//,
];

/** The first draft of a release's description: what git knows, and a box for each question that a person answers. */
export function releaseBrief({ range, commits, bodies, numstat }: Release): string {
  const files = appFiles(numstat);
  const breaking = new Set([...commits.map(({ message }) => message), ...bodies].flatMap(breakingLines));
  const list = (items: readonly string[], none: string): string =>
    items.length === 0 ? `${none}\n` : items.map((item) => `- ${item}`).join("\n");
  const paths = (patterns: readonly RegExp[], what: string): string =>
    list(
      files.filter(({ path }) => patterns.some((re) => re.test(path))).map(({ path }) => `\`${path}\``),
      `No changed file looks like ${what}.`,
    );
  const own = commits.filter(({ isMerge }) => !isMerge);
  const count = `${String(files.length)} ${files.length === 1 ? "file" : "files"}`;

  return `# Release brief: \`${range}\`

## Backwards compatibility

${list([...breaking], "No commit or body has a `Breaking:` line.")}
- [ ] Old clients, stored rows and settings still work, or the lines above say what to change.

## Blast radius

${String(appLines(numstat))} app lines in ${count}.

- [ ] Who is hit if this is wrong, how you notice, and how you undo it.

## Migrations

${paths(MIGRATION_PATTERNS, "a migration")}
- [ ] Each one is safe while the last release still runs, and after a rollback.

## Infra

${paths(INFRA_PATTERNS, "infrastructure")}
- [ ] What has to change before the deploy: settings, secrets, queues, DNS.

## Security

- [ ] What changes for logins, permissions, secrets, public addresses and new packages.

## Legal and compliance

- [ ] What changes for personal data, licenses and terms, and who has to hear of it first.

## Included commits

\`\`\`text
${own.map(({ sha, message }) => `${sha} ${message.split("\n", 1).join("")}`).join("\n")}
\`\`\``;
}

function git(...args: readonly string[]): string {
  return execFileSync("git", ["-c", "core.quotePath=false", ...args], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function readCommits(range: string): readonly Commit[] {
  const log = git("log", "-z", "--format=%h%n%p%n%B", "--end-of-options", range, "--");
  return log
    .split("\0")
    .filter((entry) => entry !== "")
    .map((entry) => {
      const [sha = "", parents = "", ...message] = entry.split("\n");
      return { sha, isMerge: parents.includes(" "), message: message.join("\n") };
    });
}

function readOptions() {
  const { values } = parseArgs({
    options: {
      base: { type: "string", default: "origin/main" },
      head: { type: "string", default: "HEAD" },
      title: { type: "string" },
      "strict-size": { type: "boolean", default: false },
      "max-app-lines": { type: "string", default: String(MAX_APP_LINES) },
      "release-brief": { type: "boolean", default: false },
      body: { type: "string", multiple: true, default: [] },
    },
  });
  const limit = values["max-app-lines"];
  // `...HEAD` is HEAD with itself, and no number is above NaN: both would pass.
  for (const name of ["base", "head"] as const) if (values[name] === "") throw new Error(`--${name} is empty`);
  if (!/^\d+$/.test(limit)) throw new Error(`--max-app-lines takes a number, and got "${limit}"`);
  const isBrief = values["release-brief"];
  if (!isBrief && values.body.length > 0) throw new Error("--body needs --release-brief");
  if (isBrief && (values.title !== undefined || values["strict-size"]))
    throw new Error("--release-brief checks nothing: run it without --title and --strict-size");
  return { ...values, isBrief, isStrict: values["strict-size"], maxAppLines: Number(limit) };
}

function runCli(): void {
  const { base, head, title, body, isBrief, isStrict, maxAppLines } = readOptions();
  // After `--end-of-options`, a base that starts with a dash is no option of git.
  const numstat = git("diff", "--numstat", "--find-renames", "--end-of-options", `${base}...${head}`, "--");
  if (isBrief) {
    const range = `${base}..${head}`;
    const commits = readCommits(range);
    if (commits.length === 0) throw new Error(`there is no commit in ${range}`);
    console.log(releaseBrief({ range, commits, numstat, bodies: body.map((file) => readFileSync(file, "utf8")) }));
    return;
  }

  const wrongTitle = title === undefined ? undefined : titleProblem(title);
  if (wrongTitle !== undefined) console.error(`error: ${wrongTitle}`);
  const lines = appLines(numstat);
  const isTooLarge = lines > maxAppLines;
  if (isTooLarge) {
    const size = `${String(lines)} app lines changed, and ${String(maxAppLines)} is the limit`;
    console.error(`${isStrict ? "error" : "warning"}: ${size}: split the pull request, or say in it why it is one`);
  }
  if (wrongTitle !== undefined || (isTooLarge && isStrict)) {
    process.exitCode = 1;
    return;
  }
  console.log(
    `ok: ${String(lines)} app lines, and ${title === undefined ? "no --title to check" : "the title is a Conventional Commit"}`,
  );
}

if (import.meta.main) {
  try {
    runCli();
  } catch (error) {
    // A base that isn't there must not pass as a small change.
    console.error(`check-pr: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  }
}
