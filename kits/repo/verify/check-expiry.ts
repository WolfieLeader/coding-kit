import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import process from "node:process";

/**
 * Stops a date that somebody set and nobody looked at again:
 *
 *   node scripts/check-expiry.ts
 *
 * - a comment `compat: expires: YYYY-MM-DD (#12)` beside a shim, or work left for later;
 * - a row under the heading `Accepted risks` in a Markdown file, with its date in the column `Until`.
 *
 * It fails from the day after the date, in UTC, on every branch. Do the work, or decide again and write a new date.
 * It reads the files that git tracks. In the table, a word such as `No end` is no date, and stays out.
 */
export type ExpiryFinding = {
  readonly file: string;
  readonly line: number;
  /** As it stands there. */
  readonly date: string;
  /** A date that doesn't exist, or that is written in another way, would never expire. */
  readonly what: "expired" | "no real date";
  readonly context: string;
};

const MARKDOWN_RE = /\.mdx?$/i;
/** Not right behind a quote, with or without a comment sign: there it is the input of a test. */
const MARKER_RE = /(?<!["'`](?:\/\/|\/\*|#|--)?\s*)\bcompat:\s*expires:\s*(\d+(?:[-/.]\d+)*)/gi;
const CONTEXT_LENGTH = 160;

/** `todayIso` is `YYYY-MM-DD`. A date holds until its day is over. */
export function auditExpiries(files: ReadonlyMap<string, string>, todayIso: string): readonly ExpiryFinding[] {
  return [...files].flatMap(([file, text]) => {
    const lines = text.split(/\r?\n/);
    const isMarkdown = MARKDOWN_RE.test(file);
    const dates = [...markers(lines, isMarkdown), ...(isMarkdown ? acceptedRisks(lines) : [])];
    return dates.flatMap(({ index, date }): ExpiryFinding[] => {
      const what = isRealDate(date) ? "expired" : "no real date";
      if (what === "expired" && date >= todayIso) return [];
      const context = (lines[index] ?? "").trim().slice(0, CONTEXT_LENGTH);
      return [{ file, line: index + 1, date, what, context }];
    });
  });
}

type DatedLine = { readonly index: number; readonly date: string };

/** In Markdown, a marker outside of `<!-- -->` is an example. */
function markers(lines: readonly string[], isMarkdown: boolean): readonly DatedLine[] {
  return lines.flatMap((line, index) => {
    const from = isMarkdown ? line.indexOf("<!--") : 0;
    return from === -1 ? [] : [...line.slice(from).matchAll(MARKER_RE)].map(([, date = ""]) => ({ index, date }));
  });
}

/** The dates of the column `Until`, in each table under the heading `Accepted risks`. */
function acceptedRisks(lines: readonly string[]): readonly DatedLine[] {
  const found: DatedLine[] = [];
  let isExample = false;
  /** How deep the heading `Accepted risks` is, or 0 outside of its section. */
  let section = 0;
  /** The place of `Until` in the table, -1 when it has none, and undefined outside of a table. */
  let column: number | undefined;

  for (const [index, line] of lines.entries()) {
    if (/^\s*(?:```|~~~)/.test(line)) isExample = !isExample;
    if (isExample) continue;

    const level = /^#{1,6}(?=\s)/.exec(line)?.[0].length ?? 0;
    if (level > 0 && /accepted risks/i.test(line)) section = level;
    else if (level > 0 && level <= section) section = 0;

    if (section === 0 || !line.includes("|")) {
      column = undefined;
      continue;
    }
    const cells = line
      .trim()
      .replace(/^\|/, "")
      .split(/(?<!\\)\|/);
    if (column === undefined) {
      column = cells.findIndex((cell) => cell.replaceAll(/[^a-z]/gi, "").toLowerCase() === "until");
      continue;
    }
    // Somebody who strikes a date out writes the new one beside it.
    const date = [...(cells[column] ?? "").matchAll(/\d{4}-\d{1,2}-\d{1,2}/g)].map(([text]) => text).toSorted();
    const last = date.at(-1);
    if (last !== undefined) found.push({ index, date: last });
  }
  return found;
}

function isRealDate(text: string): boolean {
  // `Date` makes 2 March of 30 February, and that prints as another date.
  const time = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(`${text}T00:00:00Z`) : Number.NaN;
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text);
}

/** The tracked files that can hold a date. Git leaves out binary files. */
function candidates(): ReadonlyMap<string, string> {
  const words = "compat:[[:space:]]*expires:|accepted risks";
  const { status, stdout, stderr } = spawnSync("git", ["grep", "-IilzE", "-e", words, "--", "."], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  // 1 says that no file has them.
  if (status !== 0 && status !== 1) {
    console.error(`check-expiry: git grep failed: ${stderr.trim()}`);
    process.exit(2);
  }
  const names = stdout.split("\0").filter((name) => name !== "");
  return new Map(names.map((name) => [name, readFileSync(name, "utf8")]));
}

if (import.meta.main) {
  const findings = auditExpiries(candidates(), new Date().toISOString().slice(0, 10));
  for (const { file, line, date, what, context } of findings) {
    const problem = what === "expired" ? `expired on ${date}` : `${date} is no date such as 2027-01-31`;
    console.error(`${file}:${String(line)}: ${problem}: ${context}`);
  }
  if (findings.length > 0) {
    console.error("Do what the line waits for and take it out, or decide again and write a new date.");
    process.exitCode = 1;
  }
}
