#!/usr/bin/env node
/**
 * Prints reports of a rule that have no label yet, each with the code around it. The order comes
 * from a hash of the place, so labels cover all repositories and nobody picks the easy ones.
 *
 *   node corpus/sample.ts [<kit>/]<rule> [count]
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { type Kit, KITS, readKit } from "./reports.ts";
import { cachedFile } from "./repos.ts";

const AROUND = 8;

const [target = "", count = "50"] = process.argv.slice(2);
const [prefix, rest] = target.split("/", 2);
const namedKit = rest === undefined ? undefined : KITS.find((name): name is Kit => name === prefix);
const rule = namedKit === undefined ? target : (rest ?? "");
const kit = namedKit ?? KITS.find((name) => readKit(name).has(rule));
if (kit === undefined || !readKit(kit).has(rule)) throw new Error(`No reports for rule "${target}"`);

const reports = [...(readKit(kit).get(rule) ?? [])];
const labeled = reports.filter(([, { label }]) => label !== "-").length;
const next = reports
  .filter(([, { label }]) => label === "-")
  .map(([place]) => ({ place, hash: createHash("sha256").update(place).digest("hex") }))
  .toSorted((a, b) => (a.hash < b.hash ? -1 : 1))
  .slice(0, Number(count));

console.log(`${rule}: ${String(reports.length)} reports, ${String(labeled)} labeled\n`);
for (const { place } of next) {
  const [, path = "", at = "0"] = /^(.*):(\d+):\d+$/.exec(place) ?? [];
  const lines = readFileSync(cachedFile(path), "utf8").split("\n");
  const line = Number(at);
  console.log(`=== ${place}`);
  for (let i = Math.max(1, line - AROUND); i <= Math.min(lines.length, line + AROUND); i += 1) {
    console.log(`${i === line ? ">" : " "}${String(i).padStart(5)} ${(lines[i - 1] ?? "").slice(0, 200)}`);
  }
}
