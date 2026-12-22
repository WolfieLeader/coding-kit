#!/usr/bin/env node
/**
 * Runs every kit on the cases in this folder, and fails when a kit's answer is not the written one.
 *
 *   node invariants/check.ts [invariant]
 */
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";

import { buildGo, type Found, lintGo, lintTypeScript } from "../corpus/lint.ts";
import { type Invariant, type Language, LANGUAGES, parseInvariant, problem } from "./cases.ts";

/** A web service on Node, which turns on every rule these invariants name. */
const TYPESCRIPT_CONFIG = {
  runtime: ["node"],
  style: "plain",
  schema: "zod",
  server: "hono",
  database: "drizzle",
};
const ANALYZERS = join(import.meta.dirname, "../kits/go/analyzers");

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

/** The folder of one language's cases of an invariant. Each case is a folder in it, named by its number. */
function casesDir(name: string, language: Language): string {
  return language === "Go" ? join(root, "go", name, "src/cases") : join(root, "typescript", name);
}

/** What each kit reports, with file paths relative to `casesDir`. */
async function run(): Promise<Map<string, Found[]>> {
  const found = new Map<string, Found[]>();
  const all = lintTypeScript(join(root, "typescript"), TYPESCRIPT_CONFIG);
  // A Go case that doesn't compile fails by itself, in `lintGo`.
  const broken = all.find(({ rule }) => rule === "syntax");
  if (broken !== undefined)
    throw new Error(`Oxlint can't parse ${broken.file}:${String(broken.line)}`);
  await buildGo();
  await Promise.all(
    [...invariants].map(async ([name, { rules }]) => {
      const own = all.filter(({ file }) => file.startsWith(`${name}/`));
      found.set(
        `${name} TypeScript`,
        own.map((one) => ({ ...one, file: one.file.slice(name.length + 1) })),
      );
      // The analyzer's own tests hold stand-ins for the packages it knows, laid out as a GOPATH.
      const stubs = join(ANALYZERS, rules.get("Go") ?? "", "testdata");
      const env = {
        GO111MODULE: "off",
        GOFLAGS: "",
        GOPATH: [join(root, "go", name), stubs].join(delimiter),
      };
      found.set(`${name} Go`, await lintGo(casesDir(name, "Go"), env));
    }),
  );
  return found;
}

try {
  for (const [name, { cases }] of invariants) {
    for (const [language, list] of cases) {
      for (const [index, { files }] of list.entries()) {
        for (const [file, code] of files) {
          const path = join(casesDir(name, language), String(index + 1), file);
          mkdirSync(dirname(path), { recursive: true });
          writeFileSync(path, code);
        }
      }
    }
  }

  const found = await run();
  let failed = false;
  for (const [name, { rules, cases }] of invariants) {
    for (const language of LANGUAGES) {
      const list = cases.get(language) ?? [];
      const rule = rules.get(language) ?? "";
      const reports = found.get(`${name} ${language}`) ?? [];
      const known = list.filter(({ differs }) => differs !== undefined).length;
      console.log(
        `${name}: ${language} \`${rule}\`: ${String(list.length)} cases${known > 0 ? `, ${String(known)} known to differ` : ""}`,
      );
      for (const [index, one] of list.entries()) {
        const own = reports.filter(({ file }) => file.startsWith(`${String(index + 1)}/`));
        const places = own.filter((report) => report.rule === rule);
        const wrong = problem(
          one,
          new Set(
            places.map(({ file, line }) => `${file.slice(file.indexOf("/") + 1)}:${String(line)}`),
          ),
        );
        if (wrong === undefined) continue;
        failed = true;
        console.error(`  ✗ ${one.title}: ${wrong}`);
      }
    }
  }
  if (failed) process.exitCode = 1;
} finally {
  rmSync(root, { recursive: true, force: true });
}
