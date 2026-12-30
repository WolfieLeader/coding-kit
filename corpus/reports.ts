import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type Kit = "typescript" | "go" | "python" | "rust";
export const KITS: readonly Kit[] = ["typescript", "go", "python", "rust"];

/**
 * `real`: worth acting on. `false`: the code is right. `missed`: was real, and the rule no longer reports it.
 * `dropped`: the same, on purpose, to stop many false ones; the reason says so.
 */
export type Label = "real" | "false" | "missed" | "dropped" | "-";
export type Report = { readonly label: Label; readonly reason: string };
/** Reports by place, `owner/repo/path:line:column`. */
export type Reports = ReadonlyMap<string, Report>;

const REPORTS = join(import.meta.dirname, "reports");
const SCORES = join(import.meta.dirname, "SCORES.md");
const NOISY = join(import.meta.dirname, "noisy.tsv");
const LABELS: ReadonlySet<string> = new Set(["real", "false", "missed", "dropped", "-"]);

function isLabel(value: string | undefined): value is Label {
  return value !== undefined && LABELS.has(value);
}

export function parseReports(text: string): Reports {
  const reports = new Map<string, Report>();
  for (const line of text.split("\n")) {
    if (line === "") continue;
    const [label, place, reason = ""] = line.split("\t");
    if (!isLabel(label) || place === undefined) throw new Error(`Not a report: ${line}`);
    if (label !== "-" && reason === "") throw new Error(`A label needs a reason: ${line}`);
    reports.set(place, { label, reason });
  }
  return reports;
}

export function formatReports(reports: Reports): string {
  return [...reports]
    .toSorted(([a], [b]) => (a < b ? -1 : 1))
    .map(([place, { label, reason }]) => `${label}\t${place}${reason === "" ? "" : `\t${reason}`}\n`)
    .join("");
}

/** The places a rule reports now, with the labels they had. A real report that is gone stays, as `missed`. */
export function merge(before: Reports, places: Iterable<string>): Reports {
  const after = new Map<string, Report>();
  for (const place of places) {
    const old = before.get(place) ?? { label: "-", reason: "" };
    after.set(place, old.label === "missed" || old.label === "dropped" ? { ...old, label: "real" } : old);
  }
  for (const [place, old] of before) {
    if (after.has(place)) continue;
    if (old.label === "real" || old.label === "missed") after.set(place, { ...old, label: "missed" });
    if (old.label === "dropped") after.set(place, old);
  }
  return after;
}

/** Why a noisy rule stays on, by `kit/rule`: two kits can share a name, and be noisy for reasons of their own. */
export type Reasons = ReadonlyMap<string, string>;

export function parseReasons(text: string): Reasons {
  const reasons = new Map<string, string>();
  for (const line of text.split("\n")) {
    if (line === "") continue;
    const [kit = "", rule = "", reason = ""] = line.split("\t");
    if (!KITS.some((known) => known === kit)) throw new Error(`Not a kit: ${line}`);
    if (reason === "") throw new Error(`A noisy rule needs a reason: ${line}`);
    const key = `${kit}/${rule}`;
    if (reasons.has(key)) throw new Error(`${key} has two reasons`);
    reasons.set(key, reason);
  }
  return reasons;
}

export function readReasons(): Reasons {
  return parseReasons(readFileSync(NOISY, "utf8"));
}

export function readKit(kit: Kit): Map<string, Reports> {
  const rules = new Map<string, Reports>();
  const dir = join(REPORTS, kit);
  if (!existsSync(dir)) return rules;
  for (const file of readdirSync(dir).toSorted()) {
    rules.set(file.replace(/\.tsv$/, ""), parseReports(readFileSync(join(dir, file), "utf8")));
  }
  return rules;
}

export function writeKit(kit: Kit, rules: ReadonlyMap<string, Reports>): void {
  rmSync(join(REPORTS, kit), { recursive: true, force: true });
  mkdirSync(join(REPORTS, kit), { recursive: true });
  for (const [rule, reports] of rules) writeFileSync(join(REPORTS, kit, `${rule}.tsv`), formatReports(reports));
}

export function count(reports: Reports, label: Label): number {
  return [...reports.values()].filter((report) => report.label === label).length;
}

/** Under this many labels, a score is luck. */
const ENOUGH = 20;

type Files = Readonly<Record<Kit, { readonly total: number; readonly enabled: (rule: string) => number }>>;

export type Score = {
  readonly reports: number;
  readonly labeled: number;
  /** The share of labeled reports that are real. */
  readonly real: number | undefined;
  /** False reports for every 1,000 files, as the labeled ones predict. */
  readonly noise: number | undefined;
  readonly verdict: "trusted" | "quiet" | "noisy" | "unknown" | "silent" | "not run";
};

/**
 * A rule is `trusted` when at least 95% of its reports are real, and `quiet` when it makes less than one false
 * report in 1,000 files. These repositories are reviewed and mature, so a rule for a rare mistake finds few real
 * ones here, and its share says little; what makes people ignore a rule is `noisy`.
 */
export function score(reports: Reports, files: number): Score {
  const made = [...reports.values()].filter(({ label }) => label !== "missed" && label !== "dropped").length;
  const found = count(reports, "real");
  const labeled = found + count(reports, "false");
  if (files === 0 && made > 0) throw new Error("A disabled rule has reports. Run the corpus again.");
  if (labeled === 0)
    return {
      reports: made,
      labeled,
      real: undefined,
      noise: undefined,
      verdict: files === 0 ? "not run" : made === 0 ? "silent" : "unknown",
    };
  const real = found / labeled;
  const noise = ((made * (1 - real)) / files) * 1000;
  const verdict = real >= 0.95 && labeled >= ENOUGH ? "trusted" : noise < 1 ? "quiet" : "noisy";
  return { reports: made, labeled, real, noise, verdict };
}

/** What is wrong with the reasons: a noisy rule has none, or a rule that is not noisy has one. */
export function checkReasons(
  kits: ReadonlyMap<Kit, ReadonlyMap<string, Reports>>,
  files: Files,
  reasons: Reasons,
): string[] {
  const noisy = new Set<string>();
  for (const [kit, rules] of kits)
    for (const [rule, reports] of rules)
      if (score(reports, files[kit].enabled(rule)).verdict === "noisy") noisy.add(`${kit}/${rule}`);
  return [
    ...[...noisy]
      .filter((rule) => !reasons.has(rule))
      .map((rule) => `${rule} is noisy: narrow it, make it optional, or say why it stays on.`),
    ...[...reasons.keys()].filter((rule) => !noisy.has(rule)).map((rule) => `${rule} is not noisy: delete its reason.`),
  ];
}

const HEADINGS: Readonly<Record<Kit, string>> = {
  typescript: "TypeScript",
  go: "Go",
  python: "Python",
  rust: "Rust",
};

/** From this many labels on, a rule with nothing real gets no check mark, however few its reports are. */
const NOTHING_REAL = 3;

const VERDICTS = {
  noisy: "🔧 noisy",
  unknown: "❔ label it",
  trusted: "✅ trusted",
  quiet: "✅ quiet",
  silent: "➖ no report",
  "not run": "⏸ not run",
} as const;

function showVerdict({ verdict, labeled, real }: Score): string {
  if ((verdict === "quiet" || verdict === "noisy") && real === 0 && labeled >= NOTHING_REAL)
    return `⚠️ ${verdict} (0 real)`;
  return VERDICTS[verdict];
}

/** A second digit where the first one would hide on which side of 1 the noise is, and with it the verdict. */
function showNoise(noise: number): string {
  const short = noise.toFixed(1);
  if (short !== "1.0") return short;
  return (Math.floor(noise * 100) / 100).toFixed(2);
}

export function renderScores(
  kits: ReadonlyMap<Kit, ReadonlyMap<string, Reports>>,
  files: Files,
  reasons: Reasons,
): string {
  const lines = [
    "# Scores",
    "",
    "Written by `node corpus/run.ts`. [README.md](README.md#score) says how to read it.",
    "",
  ];
  for (const [kit, rules] of kits) {
    const rows = [...rules].map(([rule, reports]) => ({
      rule,
      dropped: count(reports, "dropped"),
      ...score(reports, files[kit].enabled(rule)),
    }));
    rows.sort((a, b) => (b.noise ?? -1) - (a.noise ?? -1) || b.reports - a.reports || (a.rule < b.rule ? -1 : 1));
    lines.push(`## ${HEADINGS[kit]}`, "");
    lines.push(`${String(files[kit].total)} files.`, "");
    lines.push(
      "| Rule | Verdict | False per 1,000 files | Reports | Labeled | Real | Dropped |",
      "| --- | --- | --- | --- | --- | --- | --- |",
    );
    for (const row of rows) {
      const real = row.real === undefined ? "" : `${String(Math.floor(row.real * 100))}%`;
      const noise = row.noise === undefined ? "" : showNoise(row.noise);
      lines.push(
        `| \`${row.rule}\` | ${showVerdict(row)} | ${noise} | ${String(row.reports)} | ${String(row.labeled)} | ${real} | ${row.dropped === 0 ? "" : String(row.dropped)} |`,
      );
    }
    lines.push("");
    const kept = rows.filter(({ verdict }) => verdict === "noisy");
    if (kept.length > 0) {
      lines.push("| Noisy rule | Why it stays on |", "| --- | --- |");
      for (const { rule } of kept) lines.push(`| \`${rule}\` | ${reasons.get(`${kit}/${rule}`) ?? ""} |`);
      lines.push("");
    }
  }
  return lines.join("\n");
}

export function readScores(): string {
  return readFileSync(SCORES, "utf8");
}

export function writeScores(text: string): void {
  writeFileSync(SCORES, text);
}
