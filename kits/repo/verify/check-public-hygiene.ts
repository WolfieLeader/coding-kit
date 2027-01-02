import { spawnSync } from "node:child_process";
import process from "node:process";
import { parseArgs } from "node:util";

/**
 * Stops what a public repository shouldn't tell about the computer it was written on.
 *
 *   node scripts/check-public-hygiene.ts [--ignore=<folder or file>]... [base]
 *
 * It reads the lines that the branch adds to the base, committed or not, so old lines stop nobody. It also reads each
 * commit of the branch with its message: what a later commit takes out stays in the history, where everyone finds it.
 *
 * The `pre-push` hook looks for the first two as well, but a hook runs only on a computer that turned it on. This one
 * also runs in CI, and says which line. It doesn't read files that git doesn't track yet.
 */
export type HygieneFinding = {
  /** The commit that added it, when the text is a log. */
  readonly commit?: string;
  /** Empty for the message of a commit. */
  readonly file: string;
  /** 0 for the file itself. */
  readonly line: number;
  readonly what: string;
};

/**
 * Brackets around a slash keep a pattern from matching this file. Each wants a name after the folder: code that
 * compares a path with the folder itself, a route such as `/v2/Users/42/` and a name for anyone tell nothing.
 */
const COMPUTER_RES: readonly RegExp[] = [
  // Something in a home folder. In front of it stands no folder, but maybe a drive, `-I` or a link's `file`.
  /(?:(?<![\w.})])|(?<=[/][a-z])|(?<=(?<![\w-])-(?:[A-Za-z]|isystem))|(?<=:[/]{2}file|\bfile:[/]{2}[\w.-]+))[/]Users[/](?!(?:Shared|runner|me|you|[Uu]ser|[Uu]sername|someone|test|example)[/])\w[\w.-]*[/]/,
  // The home folder alone. It looks like a route, so only where a folder is expected: `HOME=`, `"cwd": "`, `cd `.
  /(?:(?:HOME|PWD|CWD|DIR|ROOT|[Hh]ome|pwd|[Cc]wd|[Dd]ir|[Dd]irectory|[Ff]older|[Rr]oot|[Ww]orkspace)(?:[\\]?["'`])?(?:\s*[:=]\s*|\s+)|\bcd\s+)(?:[\\]?["'`])?[/]Users[/](?!(?:Shared|runner|me|you|[Uu]ser|[Uu]sername|someone|test|example)(?![\w.-]))\w/,
  /(?<![\w.})])[/](?:private[/](?:var|tmp)|var[/]folders)[/]\w/,
  /(?<![A-Za-z])[A-Za-z]:(?:[\\]{1,2}|[/])[Uu]sers(?:[\\]{1,2}|[/])(?!(?:Public|Default|All Users|runner|runneradmin|me|you|[Uu]ser|[Uu]sername|someone|test|example)(?![\w.-]))\w/,
];

function hasTailnetHost(text: string): boolean {
  for (const [token] of text.matchAll(/[A-Za-z0-9._-]+/g)) {
    const host = token.toLowerCase().replace(/^\.+|\.+$/g, "");
    if (!host.endsWith(".ts.net")) continue;
    const prefix = host.slice(0, -".ts.net".length);
    if (prefix === "" || prefix.endsWith(".")) continue;
    const label = prefix.split(".").at(-1) ?? "";
    if (label === "" || label === "example" || label === "tailnet") continue;
    return true;
  }
  return false;
}

const LEAKS: readonly { readonly what: string; readonly matches: (text: string) => boolean }[] = [
  {
    what: "a path on someone's computer",
    matches: (text) => COMPUTER_RES.some((re) => re.test(text)),
  },
  { what: "a host of a Tailscale network", matches: hasTailnetHost },
  // OpenCode's. It starts with the time in hexadecimal, and a made-up one often has no digit.
  {
    what: "an agent's session ID",
    matches: (text) => /(?<![A-Za-z0-9])ses_(?=[A-Za-z]*\d)[A-Za-z0-9]{20}/.test(text),
  },
];
const leaksIn = (text: string): readonly string[] =>
  LEAKS.filter(({ matches }) => matches(text)).map(({ what }) => what);

/** Nothing in a diff starts with a space, outside of its hunks. */
const MESSAGE_INDENT = "    ";
/** A log in which each message stands between its commit and the diff. */
const LOG_FORMAT = `--format=commit %h%n%w(0,${String(MESSAGE_INDENT.length)},${String(MESSAGE_INDENT.length)})%B`;

const HANDOFF_RE = /(?:^|\/)(?:REVIEW-TO-PARENT|HANDOFF|AGENT-NOTES)\.md$/;

/** Reads a diff as git prints it, with the prefixes `a/` and `b/`, or a log of them in `LOG_FORMAT`. */
export function auditPublicHygiene(diff: string): readonly HygieneFinding[] {
  const findings: HygieneFinding[] = [];
  let commit: { readonly commit?: string } = {};
  let file = "";
  let line = 0;
  // What the hunk still holds. An added line can look like a header, so only the numbers say where it ends.
  let removed = 0;
  let added = 0;

  for (const text of diff.split("\n")) {
    if (removed > 0 || added > 0) {
      const sign = text.charAt(0);
      if (sign === "\\") continue;
      if (sign !== "+") removed -= 1;
      if (sign === "-") continue;
      if (sign === "+") findings.push(...leaksIn(text).map((what) => ({ ...commit, file, line, what })));
      added -= 1;
      line += 1;
      continue;
    }

    const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(text);
    if (hunk !== null) {
      removed = Number(hunk[1] ?? 1);
      line = Number(hunk[2]);
      added = Number(hunk[3] ?? 1);
      continue;
    }
    const id = /^commit (\S+)$/.exec(text)?.[1];
    if (id !== undefined) {
      commit = { commit: id };
      file = "";
      line = 0;
      continue;
    }
    if (text.startsWith(MESSAGE_INDENT)) {
      line += 1;
      findings.push(...leaksIn(text).map((what) => ({ ...commit, file: "", line, what })));
      continue;
    }
    const quoted = QUOTED_NAME_RE.exec(text);
    const name = quoted ?? NAME_RE.exec(text);
    const found = name?.[1] ?? name?.[2] ?? name?.[3] ?? file;
    file = quoted === null ? found : unquote(found);
    if ((text.startsWith("new file mode ") || name?.[3] !== undefined) && HANDOFF_RE.test(file)) {
      findings.push({ ...commit, file, line: 0, what: "an agent's handoff note" });
    }
  }
  return findings;
}

/** Git ends a name that has a space in it with a tab. */
const NAME_RE = /^(?:diff --git a\/(.+) b\/\1|\+\+\+ b\/(.+?)\t?|(?:rename|copy) to (.+))$/;
const QUOTED_NAME_RE = /^(?:diff --git "a\/(.+)" "b\/\1"|\+\+\+ "b\/(.+)"|(?:rename|copy) to "(.+)")$/;
const ESCAPES: Readonly<Record<string, string>> = {
  a: "\x07",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
  v: "\v",
};

/** Git writes a name that has a quote, a `\` or a control character as a string of C. */
function unquote(name: string): string {
  return name.replaceAll(/\\([0-7]{3}|.)/g, (_all, code: string) =>
    code.length === 3 ? String.fromCharCode(Number.parseInt(code, 8)) : (ESCAPES[code] ?? code),
  );
}

function git(...args: readonly string[]): string | undefined {
  const res = spawnSync("git", ["-c", "core.quotePath=false", "-c", "diff.relative=false", ...args], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  return res.status === 0 ? res.stdout : undefined;
}

function fail(message: string): never {
  console.error(`check-public-hygiene: ${message}`);
  process.exit(2);
}

/** Refuses an option that it doesn't know: it would check something else than asked. */
function parseCli(): { readonly ignore: readonly string[]; readonly ref: string } {
  try {
    const { values, positionals } = parseArgs({
      options: { ignore: { type: "string", multiple: true } },
      allowPositionals: true,
    });
    return {
      ignore: values.ignore ?? [],
      ref: positionals[0] ?? process.env["VERIFY_BASE"] ?? "origin/main",
    };
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
}

function runCli(): void {
  const { ignore, ref } = parseCli();
  const base = git("merge-base", ref, "HEAD")?.trim();
  if (base === undefined) fail(`no commit in common with ${ref}: fetch it, or pass another base`);
  // The flags undo the git settings that would change how the diff reads.
  const plain = ["--no-ext-diff", "--no-textconv", "--no-color", "--src-prefix=a/", "--dst-prefix=b/"];
  const options = [...plain, "--submodule=short", "--text", "--unified=0", "--find-renames"];
  const diff = git("diff", ...options, base);
  if (diff === undefined) fail("git diff failed, or printed more than 256 MB");
  // Of a merge, only what it changes itself: the rest is old, or stands in another commit.
  const log = git("log", "--patch", "--diff-merges=remerge", LOG_FORMAT, ...options, `${base}..HEAD`);
  if (log === undefined) fail("git log failed (it needs git 2.35), or printed more than 256 MB");

  const isIgnored = (file: string): boolean => ignore.some((path) => `${file}/`.startsWith(path.replace(/\/?$/, "/")));
  const findings = [diff, log].flatMap(auditPublicHygiene).filter(({ file }) => !isIgnored(file));
  // Without the text that it found: everyone can read the log of a public repository.
  for (const finding of findings) console.error(`${placeOf(finding)}: ${finding.what}`);
  if (findings.length > 0) {
    console.error("Take it out, or write a placeholder such as `<you>`. --ignore leaves out a folder that needs it.");
    if (findings.some(({ commit }) => commit !== undefined)) {
      console.error("A commit keeps what a later one takes out: change the commit itself with git rebase.");
    }
    process.exit(1);
  }
}

function placeOf({ commit, file, line }: HygieneFinding): string {
  if (commit !== undefined && file === "") return `commit ${commit}, line ${String(line)} of its message`;
  return `${commit === undefined ? "" : `commit ${commit}, `}${file}${line === 0 ? "" : `:${String(line)}`}`;
}

if (import.meta.main) {
  runCli();
}
