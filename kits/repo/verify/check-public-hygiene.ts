import { spawnSync } from "node:child_process";
import process from "node:process";
import { parseArgs } from "node:util";

/**
 * Stops what a public repository shouldn't tell about the computer it was written on.
 *
 *   node scripts/check-public-hygiene.ts [--ignore=<folder or file>]... [base]
 *
 * It reads the lines that the branch adds to the base, committed or not, so old lines stop nobody. The
 * `pre-push` hook looks for the first two as well, but a hook runs only on a computer that turned it on.
 * This one also runs in CI, and says which line. It doesn't read files that git doesn't track yet.
 */
export type HygieneFinding = {
  readonly file: string;
  /** 0 for the file itself. */
  readonly line: number;
  readonly what: string;
};

/**
 * Brackets around a slash keep a pattern from matching this file. Each wants a name after the folder: code that
 * compares a path with the folder itself, a route such as `/v2/Users/42/` and a name for anyone tell nothing.
 */
const LEAKS: readonly { readonly what: string; readonly re: RegExp }[] = [
  {
    what: "a path on someone's computer",
    re: /(?:(?<![\w.})])|(?<=[/][a-z]))[/]Users[/](?!(?:Shared|runner|me|you|[Uu]ser|[Uu]sername|someone|test|example)[/])[\w.-]+[/]|(?<![\w.})])[/]private[/](?:var|tmp)[/][\w.-]+|(?<![A-Za-z])[A-Za-z]:[\\]{1,2}[Uu]sers[\\]{1,2}(?!(?:Public|Default|runneradmin|me|you|[Uu]ser|[Uu]sername|someone|test|example)[\\])[\w.-][\w. -]*[\\]/,
  },
  { what: "a host of a Tailscale network", re: /[a-z0-9](?<!(?<![\w-])(?:example|tailnet))\.ts\.net\b/i },
  // OpenCode's. It starts with the time in hexadecimal, and a made-up one often has no digit.
  { what: "an agent's session ID", re: /(?<![A-Za-z0-9])ses_(?=[A-Za-z]*\d)[A-Za-z0-9]{20}/ },
];

const HANDOFF_RE = /(?:^|\/)(?:REVIEW-TO-PARENT|HANDOFF|AGENT-NOTES)\.md$/;

/** Reads a diff as git prints it, with the prefixes `a/` and `b/`. */
export function auditPublicHygiene(diff: string): readonly HygieneFinding[] {
  const findings: HygieneFinding[] = [];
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
      if (sign === "+") {
        for (const { what, re } of LEAKS) if (re.test(text)) findings.push({ file, line, what });
      }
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
    // Git ends a name that has a space in it with a tab.
    const name = /^(?:diff --git a\/(.+) b\/\1|\+\+\+ b\/(.+?)\t?|(?:rename|copy) to (.+))$/.exec(text);
    file = name?.[1] ?? name?.[2] ?? name?.[3] ?? file;
    if ((text.startsWith("new file mode ") || name?.[3] !== undefined) && HANDOFF_RE.test(file)) {
      findings.push({ file, line: 0, what: "an agent's handoff note" });
    }
  }
  return findings;
}

function git(...args: readonly string[]): string | undefined {
  const res = spawnSync("git", ["-c", "core.quotePath=false", ...args], {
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
    return { ignore: values.ignore ?? [], ref: positionals[0] ?? process.env["VERIFY_BASE"] ?? "origin/main" };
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
  const diff = git("diff", ...plain, "--submodule=short", "--text", "--unified=0", "--find-renames", base);
  if (diff === undefined) fail("git diff failed, or printed more than 256 MB");

  const isIgnored = (file: string): boolean => ignore.some((path) => `${file}/`.startsWith(path.replace(/\/?$/, "/")));
  const findings = auditPublicHygiene(diff).filter(({ file }) => !isIgnored(file));
  // Without the text that it found: everyone can read the log of a public repository.
  for (const { file, line, what } of findings) {
    console.error(line === 0 ? `${file}: ${what}` : `${file}:${String(line)}: ${what}`);
  }
  if (findings.length > 0) {
    console.error("Take it out, or write a placeholder such as `<you>`. --ignore leaves out a folder that needs it.");
    process.exit(1);
  }
}

if (import.meta.main) {
  runCli();
}
