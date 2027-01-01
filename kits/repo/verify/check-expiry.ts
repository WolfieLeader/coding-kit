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
 * It fails from the day after the date, in UTC, on every branch. Do the work, or decide again and write a new date. A
 * date in another form, such as `1 Jan 2027` or `TBD`, fails at once: it would never expire.
 * It reads the files that git tracks. In the table, words alone, such as `No end`, are no date and stay out.
 */
export type ExpiryFinding = {
  readonly file: string;
  readonly line: number;
  /** As it stands there. */
  readonly date: string;
  /** One that doesn't exist, or that is written in another way, would never expire. */
  readonly what: "expired" | "no real date";
  readonly context: string;
};

const MARKDOWN_RE = /\.mdx?$/i;
/** Not right behind a quote, with or without a comment sign: there it is the input of a test. */
const MARKER_RE = /(?<!["'`](?:\/\/|\/\*|#|--)?\s*)\bcompat:\s*expires:\s*/gi;
/** What stands where the date belongs: digits, or the text up to the issue or the end of the comment. */
const DATE_RE = /^(?:\d+(?:[-/.]\d+)+|\d{6,}|[^(*>:]{0,24})/;
/** A form to fill in, as a guide shows it. */
const PLACEHOLDER_RE = /^(?:YY|[<{[$%…]|\.\.\.)/i;
const CONTEXT_LENGTH = 160;

/** `todayIso` is `YYYY-MM-DD`. A date holds until its day is over. */
export function auditExpiries(files: ReadonlyMap<string, string>, todayIso: string): readonly ExpiryFinding[] {
  return [...files].flatMap(([file, text]) => {
    const lines = text.split(/\r?\n/);
    const prose = MARKDOWN_RE.test(file) ? withoutExamples(lines) : undefined;
    const dates = prose === undefined ? lines.flatMap(markers) : [...prose.flatMap(comments), ...acceptedRisks(prose)];
    return dates.flatMap(({ index, date }): ExpiryFinding[] => {
      const what = isRealDate(date) ? "expired" : "no real date";
      if (what === "expired" && date >= todayIso) return [];
      const context = (lines[index] ?? "").trim().slice(0, CONTEXT_LENGTH);
      return [{ file, line: index + 1, date, what, context }];
    });
  });
}

type DatedLine = { readonly index: number; readonly date: string };

function markers(line: string, index: number): readonly DatedLine[] {
  return [...line.matchAll(MARKER_RE)].flatMap((marker) => {
    const rest = line.slice(marker.index + marker[0].length);
    if (PLACEHOLDER_RE.test(rest)) return [];
    const date = (DATE_RE.exec(rest)?.[0] ?? "").replace(/[\s-]+$/, "");
    // Behind other words it can be a sentence about the marker, so there it has to look like a date.
    const before = line.slice(0, marker.index).trimEnd().slice(-2);
    return /^$|[/*#%;]$|--$/.test(before) || /\d|^TBD\b/i.test(date) ? [{ index, date }] : [];
  });
}

/** In Markdown, a marker outside of `<!-- -->` is an example. */
function comments(line: string, index: number): readonly DatedLine[] {
  const from = line.indexOf("<!--");
  return from === -1 ? [] : markers(line.slice(from), index);
}

/** Empties each block of code. It ends with the signs that it started with, or more of them, alone on a line. */
function withoutExamples(lines: readonly string[]): readonly string[] {
  let fence: string | undefined;
  return lines.map((line) => {
    if (fence === undefined) {
      // It can start behind the sign of a list. With more backticks behind it, it is code inside a line.
      fence = /^\s*(?:(?:[-*+]|\d+[.)])\s+)*(`{3,}(?=[^`]*$)|~{3,})/.exec(line)?.[1];
      return fence === undefined ? line : "";
    }
    if (/^\s*(`{3,}|~{3,})\s*$/.exec(line)?.[1]?.startsWith(fence) === true) fence = undefined;
    return "";
  });
}

/** The dates of the column `Until`, in each table under the heading `Accepted risks`. */
function acceptedRisks(lines: readonly string[]): readonly DatedLine[] {
  const found: DatedLine[] = [];
  /** How deep the heading `Accepted risks` is, or 0 outside of its section. */
  let section = 0;
  /** The place of `Until` in the table, -1 when it has none, and undefined outside of a table. */
  let column: number | undefined;

  for (const [index, line] of lines.entries()) {
    const level = /^#{1,6}(?=\s)/.exec(line)?.[0].length ?? 0;
    // A smaller heading belongs to the section, whatever its words are.
    if (level > 0 && (section === 0 || level <= section)) section = /accepted risks/i.test(line) ? level : 0;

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
    // Somebody who moves a date strikes the old one out. The number of an issue and a link are no date.
    const until = (cells[column] ?? "").replaceAll(/~~.*?~~|https?:\/\/[^\s)]+|#\d+/g, "");
    const dates = [...until.matchAll(/\d{4}-\d{1,2}-\d{1,2}/g)].map(([text]) => text).toSorted();
    const date = dates.at(-1) ?? (/\d/.test(until) ? until.trim() : undefined);
    if (date !== undefined) found.push({ index, date });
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
    const problem = what === "expired" ? `expired on ${date}` : `\`${date}\` is no date such as 2027-01-31`;
    console.error(`${file}:${String(line)}: ${problem}: ${context}`);
  }
  if (findings.length > 0) {
    console.error("Do what the line waits for and take it out, or decide again and write a new date.");
    process.exitCode = 1;
  }
}
