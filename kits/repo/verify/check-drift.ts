import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { posix, sep, win32 } from "node:path";
import { parseArgs } from "node:util";

/**
 * A copied config drifts: somebody turns a check off in the copy, and at the next upgrade nobody knows which lines are
 * the project's own. This holds each copy that `.coding-kit.json` names to the file of the kit that it came from:
 *
 *     node scripts/check-drift.ts                                   # offline: is each edit written down?
 *     node scripts/check-drift.ts --kit=../coding-kit               # and does the kit have a newer one?
 *     node scripts/check-drift.ts --kit=../coding-kit --record      # writes the commit and the hashes
 *
 * `.coding-kit.json` has the commit that you copied from, and for each file its path in the kit, the hash of the
 * original, and your overrides: what the kit has (`kit`), what you have instead (`here`), and why.
 *
 * It takes each override back and hashes the rest. So an edit that no override names fails, and so does an override
 * whose text is gone. It doesn't know if a reason is a good one: a reviewer reads that.
 *
 * Leave out what you are meant to write yourself, such as AGENTS.md.
 */

export interface DriftFinding {
  readonly file: string;
  readonly message: string;
}

interface Override {
  readonly name: string;
  readonly reason: string;
  readonly kit: string;
  readonly here: string;
}

interface CopiedFile {
  readonly from: string;
  readonly sha256: string;
  readonly overrides?: readonly Override[];
}

interface Manifest {
  readonly commit: string;
  readonly files: Readonly<Record<string, CopiedFile>>;
}

/** The kit's file at a commit, or undefined when it has none there. */
type ReadKit = (commit: string, from: string) => string | undefined;

const MANIFEST = ".coding-kit.json";
const RECORD = "run it with --kit=<folder of coding-kit> --record";

/** The same on Windows, where Git can check a file out with other line ends. */
const unix = (text: string): string => text.replaceAll("\r\n", "\n");
const hash = (text: string): string => createHash("sha256").update(text).digest("hex");

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const codeOf = (error: unknown): unknown => (isRecord(error) ? error["code"] : undefined);

function record(value: unknown, what: string, keys?: readonly string[]): Readonly<Record<string, unknown>> {
  if (!isRecord(value)) throw new Error(`${what} is no object`);
  const unknown = Object.keys(value).find((key) => keys?.includes(key) === false);
  if (unknown !== undefined) throw new Error(`${what} has a key that means nothing here: "${unknown}"`);
  return value;
}

function text(value: unknown, what: string): string {
  if (typeof value !== "string" || value.trim() === "") throw new Error(`${what} is empty or no text`);
  return value;
}

/** One way to write a path below a folder. Any other one could name a file outside, or the same file twice. */
function below(value: unknown, what: string): string {
  const path = text(value, what);
  const isPlain = posix.normalize(path) === path && !path.includes("\\") && !path.endsWith("/");
  if (!isPlain || win32.isAbsolute(path) || /^(?:[a-z]:|\.$|\.\.(?:\/|$))/i.test(path))
    throw new Error(`${what} is "${path}": write the path of a file below the folder, such as scripts/check-docker.ts`);
  return path;
}

function parseOverrides(value: unknown, file: string): readonly Override[] {
  if (!Array.isArray(value)) throw new Error(`overrides of ${file} is no list`);
  const overrides = value.map((item: unknown, i): Override => {
    const { name, reason, kit, here } = record(item, `override ${String(i + 1)} of ${file}`, [
      "name",
      "reason",
      "kit",
      "here",
    ]);
    const what = `override "${text(name, `the name of override ${String(i + 1)} of ${file}`)}" of ${file}`;
    if (typeof kit !== "string") throw new Error(`${what} has no \`kit\`: the text that the kit has there`);
    const mine = text(here, `\`here\` of ${what}`);
    if (unix(kit) === unix(mine)) throw new Error(`${what} changes nothing: \`kit\` and \`here\` are the same`);
    return { name: String(name), reason: text(reason, `the reason of ${what}`), kit, here: mine };
  });
  const twice = overrides.find(({ name }, i) => overrides.findIndex((other) => other.name === name) !== i);
  if (twice) throw new Error(`${file} has two overrides called "${twice.name}"`);
  return overrides;
}

/** Without a commit and hashes when they are about to be written. */
function parseManifest(source: string, isNew = false): Manifest {
  const { commit, files } = record(JSON.parse(source), MANIFEST, ["commit", "files"]);
  if (!isNew && !/^[0-9a-f]{40}$/.test(String(commit))) throw new Error(`commit is no full commit ID: ${RECORD}`);
  const entries = Object.entries(record(files, "files")).map(([file, value]): readonly [string, CopiedFile] => {
    below(file, "a path in files");
    const { from, sha256, overrides } = record(value, file, ["from", "sha256", "overrides"]);
    if (!isNew && !/^[0-9a-f]{64}$/.test(String(sha256))) throw new Error(`${file} has no sha256: ${RECORD}`);
    return [
      file,
      {
        from: below(from, `from of ${file}`),
        sha256: String(sha256),
        ...(overrides === undefined ? {} : { overrides: parseOverrides(overrides, file) }),
      },
    ];
  });
  if (entries.length === 0) throw new Error("files names no file, so nothing is checked");
  return { commit: String(commit), files: Object.fromEntries(entries) };
}

/** The copy with each override taken back, or what is wrong with the overrides. */
function takeBack(copy: string, overrides: readonly Override[]): string | readonly string[] {
  let original = copy;
  const wrong: string[] = [];
  for (const { name, kit, here } of overrides) {
    const parts = original.split(unix(here));
    if (parts.length === 2) original = parts.join(unix(kit));
    else if (parts.length === 1) wrong.push(`override "${name}" is stale: its \`here\` isn't in the file. Remove it`);
    else {
      const times = String(parts.length - 1);
      wrong.push(
        `the \`here\` of override "${name}" is in the file ${times} times: add the line before it to both texts`,
      );
    }
  }
  return wrong.length > 0 ? wrong : original;
}

/** Where two texts part, as ` It starts at line 2 of <from>.` */
function firstDifference(original: string | undefined, copy: string, from: string): string {
  if (original === undefined) return "";
  const lines = copy.split("\n");
  const at = original.split("\n").findIndex((line, i) => line !== lines[i]);
  return ` It starts ${at < 0 ? `after the end of ${from}` : `at line ${String(at + 1)} of ${from}`}.`;
}

export function checkDrift(
  source: string,
  read: (file: string) => string | undefined,
  readKit?: ReadKit,
): readonly DriftFinding[] {
  const { commit, files } = parseManifest(source);
  return Object.entries(files).flatMap(([file, { from, sha256, overrides = [] }]): readonly DriftFinding[] => {
    const copy = read(file);
    if (copy === undefined) return [{ file, message: `is gone: restore it, or take it out of ${MANIFEST}` }];

    const messages: string[] = [];
    const original = takeBack(unix(copy), overrides);
    if (typeof original !== "string") messages.push(...original);
    else if (hash(original) !== sha256) {
      const where = firstDifference(readKit?.(commit, from), original, from);
      messages.push(
        `has an edit that no override names.${where} Undo it, or add an override with its reason to ${MANIFEST}`,
      );
    }

    if (readKit) {
      const newest = readKit("HEAD", from);
      if (newest === undefined)
        messages.push(`the kit no longer has ${from}: its changelog or README says what replaced it`);
      else if (hash(newest) !== sha256) {
        const diff = `git diff ${commit.slice(0, 12)} HEAD -- ${from}`;
        messages.push(
          `the kit's ${from} changed since you copied it: merge what \`${diff}\` shows there, then ${RECORD}`,
        );
      }
    }
    return messages.map((message) => ({ file, message }));
  });
}

function git(folder: string, ...args: readonly string[]): string | undefined {
  const res = spawnSync("git", ["-C", folder, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return res.status === 0 ? res.stdout : undefined;
}

/** Its HEAD. Git looks in the folders above too, so a folder without a repository of its own answers for this project. */
function headOf(kit: string): string {
  const head = kit.trim() === "" ? undefined : git(kit, "rev-parse", "HEAD")?.trim();
  if (head === undefined) throw new Error(`--kit="${kit}" is no Git repository with a commit`);
  const top = "--show-toplevel";
  if (git(kit, "rev-parse", top) === git(".", "rev-parse", top))
    throw new Error(`--kit="${kit}" belongs to this project's repository: give the folder of a coding-kit checkout`);
  return head;
}

/** A copy, or undefined when it is gone. A link could lead to a file that nobody reviews here, so it's no copy. */
function readCopy(file: string): string | undefined {
  const noFile = `${file} is no regular file: name the file itself in ${MANIFEST}`;
  let fd: number;
  try {
    // Opened first and then checked, so that nobody can swap it in between. A pipe would wait for a writer.
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if (codeOf(error) === "ENOENT") return undefined;
    if (codeOf(error) === "ELOOP") throw new Error(noFile, { cause: error });
    throw error;
  }
  try {
    if (!fstatSync(fd).isFile()) throw new Error(noFile);
    if (!realpathSync(file).startsWith(realpathSync(".") + sep))
      throw new Error(`${file} is outside this project: a folder in its path is a link`);
    return readFileSync(fd, "utf8");
  } finally {
    closeSync(fd);
  }
}

function readManifest(): string {
  try {
    return readFileSync(MANIFEST, "utf8");
  } catch (error) {
    if (codeOf(error) !== "ENOENT") throw error;
    throw new Error(`there is no ${MANIFEST} here, so nothing is checked`, { cause: error });
  }
}

function recorded(source: string, commit: string, readKit: ReadKit): string {
  const files = Object.entries(parseManifest(source, true).files).map(
    ([file, entry]): readonly [string, CopiedFile] => {
      const original = readKit(commit, entry.from);
      if (original === undefined) throw new Error(`the kit has no file ${entry.from} at ${commit.slice(0, 12)}`);
      return [file, { ...entry, sha256: hash(original) }];
    },
  );
  return `${JSON.stringify({ commit, files: Object.fromEntries(files) }, null, 2)}\n`;
}

function runCli(): void {
  const { values } = parseArgs({ options: { kit: { type: "string" }, record: { type: "boolean" } } });
  let source = readManifest();

  const { kit } = values;
  const head = kit === undefined ? undefined : headOf(kit);
  const readKit: ReadKit | undefined =
    kit === undefined
      ? undefined
      : (commit, from) => {
          // `git show` also prints a folder, as a list of its files.
          const original = git(kit, "cat-file", "blob", `${commit}:${from}`);
          return original === undefined ? undefined : unix(original);
        };
  if (values.record) {
    if (head === undefined || !readKit) throw new Error("--record needs --kit=<folder of coding-kit>");
    source = recorded(source, head, readKit);
    writeFileSync(MANIFEST, source);
  }

  const findings = checkDrift(source, readCopy, readKit);
  for (const { file, message } of findings) console.error(`${file}: ${message}`);
  if (findings.length > 0) {
    process.exitCode = 1;
    return;
  }
  const files = Object.values(parseManifest(source).files);
  const overrides = files.reduce((sum, file) => sum + (file.overrides?.length ?? 0), 0);
  const count = files.length === 1 ? "1 copied file is" : `${String(files.length)} copied files are`;
  console.log(`ok: ${count} the kit's, with ${String(overrides)} overrides`);
}

if (import.meta.main) {
  try {
    runCli();
  } catch (error) {
    // A manifest that it can't read must not pass as a good one.
    console.error(`check-drift: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  }
}
