#!/usr/bin/env node
/**
 * Runs every rule of the TypeScript and Go kits on the public repositories in repos.json, and
 * records what they report in reports/ and SCORES.md. With `--check`, it changes no file and fails
 * when the record is out of date. Either way it fails when a real report is missed.
 *
 *   node corpus/run.ts [typescript|go] [--check]
 */
import { execFile, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

import plugin from "../kits/typescript/coding-kit/src/plugin/index.ts";
import { CACHE, checkFiles, checkout, type GoRepo, REPOS, type TypeScriptRepo } from "./repos.ts";
import {
  count,
  formatReports,
  type Kit,
  KITS,
  merge,
  readKit,
  readScores,
  renderScores,
  type Reports,
  writeKit,
  writeScores,
} from "./reports.ts";

type Places = Map<string, Set<string>>;

const exec = promisify(execFile);
const FILES: Readonly<Record<Kit, number>> = {
  typescript: REPOS.typescript.reduce((sum, { files }) => sum + files, 0),
  go: REPOS.go.reduce((sum, { files }) => sum + files, 0),
};
const ROOT = join(import.meta.dirname, "..");
const TYPESCRIPT_KIT = join(ROOT, "kits/typescript/coding-kit");
const GO_KIT = join(ROOT, "kits/go/analyzers");
const TYPESCRIPT_FILES = [
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".mts",
  ".cts",
  ".astro",
  ".vue",
  ".svelte",
];
const MAX_OUTPUT = 512 * 1024 * 1024;

function add(places: Places, rule: string, place: string): void {
  const set = places.get(rule);
  if (set === undefined) throw new Error(`Unknown rule: ${rule}`);
  set.add(place);
}

/** The kit's config for a repository, with the kit's own rules only: the corpus scores no other plugin's. */
function configFile(config: object): string {
  const kit = pathToFileURL(join(TYPESCRIPT_KIT, "src/index.ts")).href;
  const pluginSpecifier = join(TYPESCRIPT_KIT, "src/plugin/index.ts");
  return `import { defineCodingKitConfig } from ${JSON.stringify(kit)};
const own = (rules) => Object.fromEntries(Object.entries(rules ?? {}).filter(([name]) => name.startsWith("coding-kit/")));
const plugins = (entry) => (entry.jsPlugins ?? []).filter((plugin) => JSON.stringify(plugin).includes(${JSON.stringify(pluginSpecifier)}));
const config = defineCodingKitConfig({ ...${JSON.stringify(config)}, pluginSpecifier: ${JSON.stringify(pluginSpecifier)} });
export default {
  ...config,
  options: {},
  plugins: [],
  categories: {},
  jsPlugins: plugins(config),
  rules: own(config.rules),
  overrides: config.overrides.map((entry) => ({ ...entry, plugins: [], jsPlugins: plugins(entry), rules: own(entry.rules) })),
};
`;
}

type Diagnostic = {
  readonly code?: string;
  readonly filename: string;
  readonly labels: readonly { readonly span: { readonly line: number; readonly column: number } }[];
};

async function runTypeScript(repos: readonly TypeScriptRepo[]): Promise<Places> {
  const places: Places = new Map(Object.keys(plugin.rules).map((rule) => [rule, new Set()]));
  for (const { config, ...repo } of repos) {
    const dir = await checkout(repo);
    await checkFiles(repo, dir, ["."], TYPESCRIPT_FILES);
    writeFileSync(join(dir, "oxlint.corpus.config.mts"), configFile(config));
    // Oxlint exits 1 when it reports something.
    const res = spawnSync(
      join(TYPESCRIPT_KIT, "node_modules/.bin/oxlint"),
      [
        "-c",
        "oxlint.corpus.config.mts",
        "--ignore-pattern",
        "oxlint.corpus.config.mts",
        "--format=json",
        ".",
      ],
      { cwd: dir, encoding: "utf8", maxBuffer: MAX_OUTPUT },
    );
    if (!res.stdout.startsWith("{"))
      throw new Error(`${repo.repo}: oxlint failed\n${res.stdout}${res.stderr}`);
    const { diagnostics } = JSON.parse(res.stdout) as {
      readonly diagnostics: readonly Diagnostic[];
    };
    for (const { code, filename, labels } of diagnostics) {
      const rule = /^coding-kit\((.+)\)$/.exec(code ?? "")?.[1];
      const span = labels[0]?.span;
      if (rule === undefined || span === undefined) continue;
      add(places, rule, `${repo.repo}/${filename}:${String(span.line)}:${String(span.column)}`);
    }
  }
  return places;
}

/** A file for one platform: a Mac and Linux would not agree on its reports. */
function isPlatformFile(file: string): boolean {
  return (
    /_(?:linux|darwin|windows|unix|freebsd|netbsd|openbsd|amd64|arm64)(?:_test)?\.go$/.test(file) ||
    /^\/\/go:build /m.test(readFileSync(file, "utf8").split(/^package /m, 1)[0] ?? "")
  );
}

type GoOutput = Record<
  string,
  Record<string, readonly { readonly posn: string }[] | { readonly error: string }>
>;

async function runGo(repos: readonly GoRepo[]): Promise<Places> {
  const binary = join(CACHE, "coding-kit");
  mkdirSync(CACHE, { recursive: true });
  await exec("go", ["build", "-o", binary, "./cmd/coding-kit"], { cwd: GO_KIT });
  const { stdout: help } = await exec(binary, ["help"]);
  const names =
    help
      .split("Registered analyzers:")[1]
      ?.split("\n\n")[1]
      ?.matchAll(/^ {4}(\S+)/gm) ?? [];
  const places: Places = new Map([...names].map(([, name]) => [name ?? "", new Set()]));
  for (const { role, modules, ...repo } of repos) {
    const dir = await checkout(repo);
    await checkFiles(repo, dir, modules, [".go"]);
    for (const module of modules) {
      const env = { ...process.env, CODING_KIT_ROLE: role, GOWORK: "off", GOFLAGS: "-mod=mod" };
      const { stdout } = await exec(binary, ["-json", "./..."], {
        cwd: join(dir, module),
        env,
        maxBuffer: MAX_OUTPUT,
      });
      // One JSON object for each package.
      for (const text of stdout.split(/^(?=\{)/m)) {
        for (const [pkg, analyzers] of Object.entries(JSON.parse(text) as GoOutput)) {
          for (const [rule, found] of Object.entries(analyzers)) {
            if ("error" in found) throw new Error(`${repo.repo}: ${pkg}: ${found.error}`);
            for (const { posn } of found as readonly { readonly posn: string }[]) {
              if (isPlatformFile(posn.replace(/:\d+:\d+$/, ""))) continue;
              add(places, rule, `${repo.repo}/${relative(dir, posn)}`);
            }
          }
        }
      }
    }
  }
  return places;
}

/** Prints what a run adds to and removes from a rule's record; true when there is any. */
function printChanges(rule: string, before: Reports, after: Reports): boolean {
  if (formatReports(before) === formatReports(after)) return false;
  const added = [...after.keys()].filter((place) => !before.has(place));
  const gone = [...before].filter(
    ([place]) => !after.has(place) || after.get(place)?.label === "missed",
  );
  console.log(`${rule}: ${String(added.length)} added, ${String(gone.length)} gone`);
  for (const place of added.slice(0, 20)) console.log(`  + ${place}`);
  for (const [place, { label }] of gone.slice(0, 20)) console.log(`  - ${place} (${label})`);
  return true;
}

async function main(args: readonly string[]): Promise<void> {
  const check = args.includes("--check");
  const kits = KITS.filter(
    (kit) => args.includes(kit) || !KITS.some((other) => args.includes(other)),
  );

  const record = new Map<Kit, Map<string, Reports>>(KITS.map((kit) => [kit, readKit(kit)]));
  let changed = false;
  let missed = 0;
  for (const kit of kits) {
    const before = record.get(kit) ?? new Map<string, Reports>();
    const places = kit === "go" ? await runGo(REPOS.go) : await runTypeScript(REPOS.typescript);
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

  const scores = renderScores(record, FILES);
  if (check) changed ||= scores !== readScores();
  else writeScores(scores);

  if (missed > 0) {
    console.error(
      `\n${String(missed)} real reports are missed: fix the rule, or correct a label that was wrong.`,
    );
    process.exitCode = 1;
  }
  if (check && changed) {
    console.error(
      "\nThe record is out of date: run `node corpus/run.ts` and commit corpus/, so the change shows in review.",
    );
    process.exitCode = 1;
  }
}

await main(process.argv.slice(2));
