import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type Kit = "typescript" | "go";
export const KITS: readonly Kit[] = ["typescript", "go"];

/** `real`: worth acting on. `false`: the code is right. `missed`: was real, and the rule no longer reports it. */
export type Label = "real" | "false" | "missed" | "-";
export type Report = { readonly label: Label; readonly reason: string };
/** Reports by place, `owner/repo/path:line:column`. */
export type Reports = ReadonlyMap<string, Report>;

const REPORTS = join(import.meta.dirname, "reports");
const SCORES = join(import.meta.dirname, "SCORES.md");
const LABELS: ReadonlySet<string> = new Set(["real", "false", "missed", "-"]);

function isLabel(value: string | undefined): value is Label {
  return value !== undefined && LABELS.has(value);
}

export function parseReports(text: string): Reports {
  const reports = new Map<string, Report>();
  for (const line of text.split("\n")) {
    if (line === "") continue;
    const [label, place, reason = ""] = line.split("\t");
    if (!isLabel(label) || place === undefined) throw new Error(`Not a report: ${line}`);
    if ((label === "real" || label === "false") && reason === "") throw new Error(`A label needs a reason: ${line}`);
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
    after.set(place, old.label === "missed" ? { ...old, label: "real" } : old);
  }
  for (const [place, old] of before) {
    if (!after.has(place) && (old.label === "real" || old.label === "missed")) after.set(place, { ...old, label: "missed" });
  }
  return after;
}

export function readKit(kit: Kit): Map<string, Reports> {
  const rules = new Map<string, Reports>();
  for (const file of readdirSync(join(REPORTS, kit)).toSorted()) {
    rules.set(file.replace(/\.tsv$/, ""), parseReports(readFileSync(join(REPORTS, kit, file), "utf8")));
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

/** The share of labeled reports that are real, or undefined with no labels. */
export function score(reports: Reports): number | undefined {
  const real = count(reports, "real");
  const labeled = real + count(reports, "false");
  return labeled === 0 ? undefined : real / labeled;
}

export function renderScores(kits: ReadonlyMap<Kit, ReadonlyMap<string, Reports>>): string {
  const lines = ["# Scores", "", "Written by `node corpus/run.ts`. [README.md](README.md) says how to read it.", ""];
  for (const [kit, rules] of kits) {
    lines.push(`## ${kit === "go" ? "Go" : "TypeScript"}`, "", "| Rule | Reports | Labeled | Real | Score |", "| --- | --- | --- | --- | --- |");
    const rows = [...rules].map(([rule, reports]) => ({ rule, reports, score: score(reports) }));
    for (const row of rows.toSorted((a, b) => (b.score ?? -1) - (a.score ?? -1) || (a.rule < b.rule ? -1 : 1))) {
      const real = count(row.reports, "real");
      const percent = row.score === undefined ? "none yet" : `${row.score >= 0.95 ? "✅" : "🔧"} ${String(Math.floor(row.score * 100))}%`;
      lines.push(
        `| \`${row.rule}\` | ${String(row.reports.size)} | ${String(real + count(row.reports, "false"))} | ${String(real)} | ${percent} |`,
      );
    }
    lines.push("");
  }
  return lines.join("\n");
}

export function readScores(): string {
  return readFileSync(SCORES, "utf8");
}

export function writeScores(text: string): void {
  writeFileSync(SCORES, text);
}
