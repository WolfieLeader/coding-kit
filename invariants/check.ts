#!/usr/bin/env node
/**
 * Runs every kit on the cases in this folder, and fails when a kit's answer is not the written one.
 *
 *   node invariants/check.ts [invariant]
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";

import type { Found } from "../corpus/lint.ts";
import { gapProblem, type Invariant, type Language, LANGUAGES, parseInvariant, problem } from "./cases.ts";
import { blood, go, typeScript } from "./kits.ts";

const [only] = process.argv.slice(2);
const invariants = new Map<string, Invariant>();
for (const file of readdirSync(import.meta.dirname).toSorted()) {
  const name = file.replace(/\.md$/, "");
  if (name === file || name === "README" || (only !== undefined && only !== name)) continue;
  try {
    invariants.set(name, parseInvariant(readFileSync(join(import.meta.dirname, file), "utf8")));
  } catch (error) {
    throw new Error(`invariants/${file}`, { cause: error });
  }
}
if (invariants.size === 0) throw new Error(`No invariant named "${only ?? ""}"`);

const root = realpathSync(mkdtempSync(join(tmpdir(), "invariants-")));
/** The folder that a kit runs in, and in it the folder that holds one folder for each case. */
const KITS: Readonly<
  Record<Language, { readonly dir: string; readonly cases: string; readonly run: (dir: string) => Promise<Found[]> }>
> = {
  TypeScript: { dir: join(root, "typescript"), cases: "", run: typeScript },
  Go: { dir: join(root, "go"), cases: "src/cases", run: go },
  Blood: { dir: join(root, "blood"), cases: "", run: blood },
};

/** The folder of a case. Blood's cases are one package, so each has a namespace, which a hyphen can't be in. */
const caseFolder = (name: string, index: number): string => `${name.replaceAll("-", "_")}_${String(index + 1)}`;

/** Only CI has to have Blood: it is a pre-alpha that few people have installed. */
const hasBlood =
  process.env["CI"] !== undefined ||
  (process.env["PATH"] ?? "").split(delimiter).some((dir) => {
    try {
      return readdirSync(dir).includes("blood");
    } catch {
      return false;
    }
  });
const languages = LANGUAGES.filter((language) => {
  if (language === "Blood" && !hasBlood) return false;
  return [...invariants.values()].some(({ cases }) => cases.has(language));
});

try {
  for (const [name, { cases }] of invariants) {
    for (const [language, list] of cases) {
      for (const [index, { files }] of list.entries()) {
        const folder = caseFolder(name, index);
        for (const [file, code] of files) {
          const path = join(KITS[language].dir, KITS[language].cases, folder, file);
          mkdirSync(dirname(path), { recursive: true });
          writeFileSync(path, code.replace(/^namespace app$/m, `namespace flagged.${folder}`));
        }
      }
    }
  }

  const found = new Map(
    await Promise.all(
      languages.map(async (language) => [language, await KITS[language].run(KITS[language].dir)] as const),
    ),
  );
  let failed = false;
  for (const [name, { rules, cases }] of invariants) {
    for (const language of languages) {
      const list = cases.get(language);
      const named = rules.get(language);
      if (list === undefined || named === undefined) continue;
      const known = list.filter(({ bad, expected }) => bad !== expected).length;
      const count = `${String(list.length)} cases${known > 0 ? `, ${String(known)} known to differ` : ""}`;
      const who = named.length > 0 ? named.map((rule) => `\`${rule}\``).join(", ") : "nothing yet";
      console.log(`${name}: ${language} ${who}: ${count}`);
      for (const [index, one] of list.entries()) {
        const folder = `${caseFolder(name, index)}/`;
        const reports = (found.get(language) ?? []).filter(({ file }) => file.startsWith(folder));
        const place = ({ file, line }: Found): string => `${file.slice(folder.length)}:${String(line)}`;
        const refused = named.includes("blood check") ? undefined : reports.find(({ rule }) => rule === "blood check");
        const wrong =
          refused !== undefined
            ? `doesn't compile at ${place(refused)}`
            : named.length === 0
              ? reports
                  .map((report) => gapProblem(one, place(report), report.rule))
                  .find((issue) => issue !== undefined)
              : problem(one, new Set(reports.filter(({ rule }) => named.includes(rule)).map(place)));
        if (wrong === undefined) continue;
        failed = true;
        console.error(`  ✗ ${one.title}: ${wrong}`);
      }
    }
  }
  if (!hasBlood) console.log("Blood isn't installed, so its cases did not run. CI runs them.");
  if (failed) process.exitCode = 1;
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
}
