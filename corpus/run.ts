#!/usr/bin/env node
/**
 * Runs every rule of the TypeScript, Go, Python and Rust kits on the public repositories in
 * repos.json, and records what they report in reports/ and SCORES.md. With `--check`, it changes
 * no file and fails when the record is out of date. Either way it fails when a real report is
 * missed, or when a noisy rule has no reason to stay on in noisy.tsv.
 *
 *   node corpus/run.ts [typescript|go|python|rust] [--check]
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import plugin from "../kits/typescript/coding-kit/src/plugin/index.ts";
import { buildGo, buildPython, buildRust, lintGo, lintPython, lintRust, lintTypeScript } from "./lint.ts";
import {
  checkReasons,
  count,
  formatReports,
  type Kit,
  KITS,
  merge,
  readKit,
  readReasons,
  readScores,
  renderScores,
  type Reports,
  writeKit,
  writeScores,
} from "./reports.ts";
import {
  checkFiles,
  checkout,
  FILES,
  type GoRepo,
  includedTargets,
  pruneCache,
  type PythonRepo,
  REPOS,
  type RustRepo,
  type TypeScriptRepo,
} from "./repos.ts";

type Places = Map<string, Set<string>>;

const TYPESCRIPT_FILES = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts", ".astro", ".vue", ".svelte"];
const PYTHON_FILES = [".py", ".pyi"];
const RUST_FILES = [".rs"];
function add(places: Places, rule: string, place: string): void {
  const set = places.get(rule);
  if (set === undefined) throw new Error(`Unknown rule: ${rule}`);
  set.add(place);
}

async function runTypeScript(repos: readonly TypeScriptRepo[]): Promise<Places> {
  const places: Places = new Map(Object.keys(plugin.rules).map((rule) => [rule, new Set()]));
  // Oxlint runs these rules on one thread, so the repositories go side by side.
  await Promise.all(
    repos.map(async ({ config, exclude = [], ...repo }) => {
      const dir = await checkout(repo);
      await checkFiles(repo, dir, ["."], TYPESCRIPT_FILES, exclude);
      for (const { rule, file, line, column } of await lintTypeScript(dir, config, { exclude }))
        add(places, rule, `${repo.repo}/${file}:${String(line)}:${String(column)}`);
    }),
  );
  return places;
}

/** A file for one platform: a Mac and Linux would not agree on its reports. */
function isPlatformFile(file: string): boolean {
  return (
    /_(?:linux|darwin|windows|unix|freebsd|netbsd|openbsd|amd64|arm64)(?:_test)?\.go$/.test(file) ||
    /^\/\/go:build /m.test(readFileSync(file, "utf8").split(/^package /m, 1)[0] ?? "")
  );
}

async function runGo(repos: readonly GoRepo[]): Promise<Places> {
  const places: Places = new Map((await buildGo()).map((name) => [name, new Set()]));
  // One at a time: the analyzers use every core. The largest repository keeps 7 GB in use, and without a limit Go
  // lets that grow to 16 GB before it collects, which is all that a runner of GitHub has.
  for (const { role, modules, ...repo } of repos) {
    const dir = await checkout(repo);
    await checkFiles(repo, dir, modules, [".go"]);
    for (const module of modules) {
      const env = { CODING_KIT_ROLE: role, GOWORK: "off", GOFLAGS: "-mod=readonly", GOMEMLIMIT: "8GiB" };
      for (const { rule, file, line, column } of await lintGo(join(dir, module), env)) {
        if (isPlatformFile(join(dir, module, file))) continue;
        add(places, rule, `${repo.repo}/${join(module, file)}:${String(line)}:${String(column)}`);
      }
    }
  }
  return places;
}

async function runPython(repos: readonly PythonRepo[]): Promise<Places> {
  const places: Places = new Map((await buildPython()).map((name) => [name, new Set()]));
  await Promise.all(
    repos.map(async ({ exclude, ...repo }) => {
      const dir = await checkout(repo);
      const files = await checkFiles(repo, dir, ["."], PYTHON_FILES, exclude);
      const targets = includedTargets(
        files.filter((path) => !/(?:^|\/)testdata\//.test(path)),
        exclude,
      );
      for (const { rule, file, line, column } of await lintPython(dir, targets))
        add(places, rule, `${repo.repo}/${file}:${String(line)}:${String(column)}`);
    }),
  );
  return places;
}

async function runRust(repos: readonly RustRepo[]): Promise<Places> {
  const places: Places = new Map((await buildRust()).map((name) => [name, new Set()]));
  await Promise.all(
    repos.map(async ({ exclude, ...repo }) => {
      const dir = await checkout(repo);
      const files = await checkFiles(repo, dir, ["."], RUST_FILES, exclude);
      const targets = includedTargets(
        files.filter((path) => !/(?:^|\/)testdata\//.test(path)),
        exclude,
      );
      for (const { rule, file, line, column } of await lintRust(dir, targets))
        add(places, rule, `${repo.repo}/${file}:${String(line)}:${String(column)}`);
    }),
  );
  return places;
}

const RUNNERS: Readonly<Record<Kit, () => Promise<Places>>> = {
  typescript: () => runTypeScript(REPOS.typescript),
  go: () => runGo(REPOS.go),
  python: () => runPython(REPOS.python),
  rust: () => runRust(REPOS.rust),
};

/** Prints what a run adds to and removes from a rule's record; true when there is any. */
function printChanges(rule: string, before: Reports, after: Reports): boolean {
  if (formatReports(before) === formatReports(after)) return false;
  const added = [...after.keys()].filter((place) => !before.has(place));
  const gone = [...before].filter(([place]) => !after.has(place) || after.get(place)?.label === "missed");
  console.log(`${rule}: ${String(added.length)} added, ${String(gone.length)} gone`);
  for (const place of added.slice(0, 20)) console.log(`  + ${place}`);
  for (const [place, { label }] of gone.slice(0, 20)) console.log(`  - ${place} (${label})`);
  return true;
}

async function main(args: readonly string[]): Promise<void> {
  const check = args.includes("--check");
  const kits = KITS.filter((kit) => args.includes(kit) || !KITS.some((other) => args.includes(other)));

  const record = new Map<Kit, Map<string, Reports>>(KITS.map((kit) => [kit, readKit(kit)]));
  let changed = false;
  let missed = 0;
  pruneCache();
  const runs = await Promise.all(kits.map(async (kit) => ({ kit, places: await RUNNERS[kit]() })));
  for (const { kit, places } of runs) {
    const before = record.get(kit) ?? new Map<string, Reports>();
    const after = new Map<string, Reports>();
    for (const [rule, found] of [...places].toSorted(([a], [b]) => (a < b ? -1 : 1))) {
      const old = before.get(rule);
      const merged = merge(old ?? new Map(), found);
      after.set(rule, merged);
      changed = printChanges(rule, old ?? new Map(), merged) || old === undefined || changed;
      missed += count(merged, "missed");
    }
    changed ||= [...before.keys()].some((rule) => !after.has(rule));
    record.set(kit, after);
    if (!check) writeKit(kit, after);
  }

  const reasons = readReasons();
  const scores = renderScores(record, FILES, reasons);
  if (check) changed ||= scores !== readScores();
  else writeScores(scores);

  if (missed > 0) {
    console.error(`\n${String(missed)} real reports are missed: fix the rule, or correct a label that was wrong.`);
    process.exitCode = 1;
  }
  for (const problem of checkReasons(record, FILES, reasons)) {
    console.error(`\n${problem} See corpus/noisy.tsv.`);
    process.exitCode = 1;
  }
  if (check && changed) {
    console.error(
      "\nThe record is out of date: run `node corpus/run.ts` and commit corpus/, so the change shows in review.",
    );
    process.exitCode = 1;
  }
}

if (import.meta.main) await main(process.argv.slice(2));
