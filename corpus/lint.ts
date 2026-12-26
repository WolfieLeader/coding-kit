/** Runs the rules of one kit on a folder, as a repository that installed the kit would, and says where they report. */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

import { CACHE, pruneCache } from "./repos.ts";

export type Found = {
  readonly rule: string;
  readonly file: string;
  readonly line: number;
  readonly column: number;
};

const exec = promisify(execFile);
const ROOT = join(import.meta.dirname, "..");
const TYPESCRIPT_KIT = join(ROOT, "kits/typescript/coding-kit");
const GO_KIT = join(ROOT, "kits/go/analyzers");
/** One for each checkout of the kit: two that run at once would otherwise score each other's rules. */
const CHECKOUT = createHash("sha256").update(ROOT).digest("hex").slice(0, 8);
const GO_BINARY = join(CACHE, `coding-kit-${CHECKOUT}`);
const CONFIG = `oxlint.corpus-${CHECKOUT}.config.mts`;
const MAX_OUTPUT = 512 * 1024 * 1024;

/** The kit's config. `isOwn` keeps the kit's own rules only: the corpus doesn't measure another plugin's rules. */
function configFile(config: object, isOwn: boolean): string {
  const kit = pathToFileURL(join(TYPESCRIPT_KIT, "src/index.ts")).href;
  const pluginSpecifier = join(TYPESCRIPT_KIT, "src/plugin/index.ts");
  const load = `import { defineCodingKitConfig } from ${JSON.stringify(kit)};
const config = defineCodingKitConfig({ ...${JSON.stringify(config)}, pluginSpecifier: ${JSON.stringify(pluginSpecifier)} });
`;
  if (!isOwn) return `${load}export default { ...config, options: {} };\n`;
  return `${load}const own = (rules) => Object.fromEntries(Object.entries(rules ?? {}).filter(([name]) => name.startsWith("coding-kit/")));
const plugins = (entry) => (entry.jsPlugins ?? []).filter((plugin) => JSON.stringify(plugin).includes(${JSON.stringify(pluginSpecifier)}));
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
  readonly message: string;
  readonly filename: string;
  readonly labels: readonly { readonly span: { readonly line: number; readonly column: number } }[];
};

/** Fails when a rule crashes, or when Oxlint can't parse a file: no rule would have read it. */
export async function lintTypeScript(dir: string, config: object, isOwn = true): Promise<Found[]> {
  writeFileSync(join(dir, CONFIG), configFile(config, isOwn));
  const { stdout, stderr } = await exec(
    join(TYPESCRIPT_KIT, "node_modules/.bin/oxlint"),
    ["-c", CONFIG, "--ignore-pattern", "oxlint.corpus*.config.mts", "--format=json", "."],
    { cwd: dir, maxBuffer: MAX_OUTPUT },
    // Oxlint exits 1 when it reports something.
  ).catch((error: unknown) => error as { readonly stdout: string; readonly stderr: string });
  if (!stdout.startsWith("{")) throw new Error(`${dir}: oxlint failed\n${stdout}${stderr}`);
  const { diagnostics } = JSON.parse(stdout) as { readonly diagnostics: readonly Diagnostic[] };
  return diagnostics.flatMap(({ code, message, filename, labels }) => {
    const span = labels[0]?.span;
    if (code === undefined) throw new Error(`${dir}/${filename}:${String(span?.line ?? 0)}: ${message}`);
    const [, plugin, rule] = /^(.+?)\((.+)\)$/.exec(code) ?? [];
    return rule === undefined || (isOwn && plugin !== "coding-kit")
      ? []
      : [{ rule, file: filename, line: span?.line ?? 0, column: span?.column ?? 0 }];
  });
}

/** Builds the Go analyzers for `lintGo`, and returns their names. */
export async function buildGo(): Promise<string[]> {
  mkdirSync(CACHE, { recursive: true });
  pruneCache();
  await exec("go", ["build", "-o", GO_BINARY, "./cmd/coding-kit"], { cwd: GO_KIT });
  const { stdout } = await exec(GO_BINARY, ["help"]);
  const names =
    stdout
      .split("Registered analyzers:")[1]
      ?.split("\n\n")[1]
      ?.matchAll(/^ {4}(\S+)/gm) ?? [];
  return [...names].map(([, name]) => name ?? "");
}

type GoOutput = Record<string, Record<string, readonly { readonly posn: string }[] | { readonly error: string }>>;

/** Fails when a package does not compile. */
export async function lintGo(dir: string, env: NodeJS.ProcessEnv): Promise<Found[]> {
  const { stdout } = await exec(GO_BINARY, ["-json", "./..."], {
    cwd: dir,
    env: { ...process.env, ...env },
    maxBuffer: MAX_OUTPUT,
  });
  const all: Found[] = [];
  // One JSON object for each package.
  for (const text of stdout.split(/^(?=\{)/m)) {
    for (const [pkg, analyzers] of Object.entries(JSON.parse(text) as GoOutput)) {
      for (const [rule, found] of Object.entries(analyzers)) {
        if ("error" in found) throw new Error(`${dir}: ${pkg}: ${found.error}`);
        for (const { posn } of found as readonly { readonly posn: string }[]) {
          const [, file = "", line, column] = /^(.*):(\d+):(\d+)$/.exec(posn) ?? [];
          all.push({ rule, file: relative(dir, file), line: Number(line), column: Number(column) });
        }
      }
    }
  }
  return all;
}
