/** Runs the rules of one kit on a folder, as a repository that installed the kit would, and says where they report. */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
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
const PYTHON_KIT = join(ROOT, "kits/python/analyzers");
const RUST_KIT = join(ROOT, "kits/rust/analyzers");
const PYTHON_CMD = ["run", "--quiet", "--locked", "--no-dev", "--project", PYTHON_KIT, "coding-kit"] as const;
/** One for each checkout of the kit: two that run at once would otherwise score each other's rules. */
const CHECKOUT = createHash("sha256").update(ROOT).digest("hex").slice(0, 8);
const GO_BINARY = join(CACHE, `coding-kit-${CHECKOUT}`);
/**
 * Each run has its own, in the folder that it lints: Oxlint reads the globs of a config from the config's folder, so
 * one in a temp folder would turn `overrides` off.
 */
const CONFIG = `oxlint.corpus-${CHECKOUT}-${String(process.pid)}.config.mts`;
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

type LintOptions = {
  /** Keep the kit's own rules only. */
  readonly isOwn?: boolean;
  /** Files and folders to leave out, from `dir`. */
  readonly exclude?: readonly string[];
};

/** Fails when a rule crashes, or when Oxlint can't parse a file: no rule would have read it. */
export async function lintTypeScript(
  dir: string,
  config: object,
  { isOwn = true, exclude = [] }: LintOptions = {},
): Promise<Found[]> {
  const configPath = join(dir, CONFIG);
  const ignored = ["oxlint.corpus*.config.mts", ...exclude.map((path) => `/${path}`)];
  writeFileSync(configPath, configFile(config, isOwn));
  const { stdout, stderr } = await exec(
    join(TYPESCRIPT_KIT, "node_modules/.bin/oxlint"),
    ["-c", CONFIG, ...ignored.flatMap((pattern) => ["--ignore-pattern", pattern]), "--format=json", "."],
    { cwd: dir, maxBuffer: MAX_OUTPUT },
    // Oxlint exits 1 when it reports something.
  )
    .catch((error: unknown) => error as { readonly stdout: string; readonly stderr: string })
    .finally(() => rmSync(configPath, { force: true }));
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

type ExecOutput = { readonly stdout: string; readonly stderr: string; readonly code?: number | string | undefined };

/** Reads the rule names listed under `rules:` in `--help`. */
export function parseRules(help: string, name: string): string[] {
  const section = help.split("\nrules:\n")[1]?.split("\n\n")[0];
  const rules = [...(section ?? "").matchAll(/^ {2}([\w-]+): /gm)].map(([, rule = ""]) => rule);
  if (rules.length === 0) throw new Error(`${name} --help listed no rules`);
  return rules;
}

/**
 * Parses `file:line:column: rule: message` lines from the Python or Rust analyzer.
 * Exit 0 means clean and exit 1 means findings, both with an empty stderr. Anything else throws.
 */
export function parseOwnReports(
  stdout: string,
  stderr: string,
  code: number | string | undefined,
  name: string,
): Found[] {
  if (code !== undefined && code !== 0 && code !== 1)
    throw new Error(`${name} failed (exit ${String(code)})\n${stderr}${stdout}`);
  const found: Found[] = [];
  for (const line of stdout.split("\n")) {
    if (line === "") continue;
    const match = /^(.+?):(\d+):(\d+): ([\w-]+): /.exec(line);
    if (match === null) throw new Error(`${name} printed unexpected output: ${line}`);
    const [, file = "", row = "", column = "", rule = ""] = match;
    found.push({ rule, file, line: Number(row), column: Number(column) });
  }
  // Python also exits 1 when it crashes, before its first finding or after some.
  if (stderr !== "" || (code === 1) !== found.length > 0) throw new Error(`${name} failed\n${stderr}`);
  return found;
}

async function runAnalyzer(program: string, args: readonly string[], cwd: string): Promise<ExecOutput> {
  return await exec(program, args, { cwd, maxBuffer: MAX_OUTPUT }).catch((error: unknown) => {
    const output = error as Partial<ExecOutput>;
    if (typeof output.stdout === "string" && typeof output.stderr === "string") {
      return { stdout: output.stdout, stderr: output.stderr, code: output.code };
    }
    throw error;
  });
}

/** Syncs the Python analyzer environment once for `lintPython`, and returns its rule names. */
export async function buildPython(): Promise<string[]> {
  const { stdout } = await exec("uv", [...PYTHON_CMD, "--help"], { cwd: ROOT });
  return parseRules(stdout, "coding-kit");
}

/** Fails when a file does not parse, cannot be read, or a rule crashes (exit 2). */
export async function lintPython(dir: string, targets: readonly string[] = ["."]): Promise<Found[]> {
  const output = await runAnalyzer("uv", [...PYTHON_CMD, "--", ...targets], dir);
  return parseOwnReports(output.stdout, output.stderr, output.code, `${dir}: coding-kit`);
}

function rustBinary(): string {
  const target = resolve(RUST_KIT, process.env["CARGO_TARGET_DIR"] || "target");
  return join(target, "release", process.platform === "win32" ? "cargo-coding-kit.exe" : "cargo-coding-kit");
}

/** Builds the Rust analyzer in release mode for `lintRust`, and returns its rule names. */
export async function buildRust(): Promise<string[]> {
  // Run inside RUST_KIT so a corpus repository's rust-toolchain.toml never overrides the toolchain.
  const { stdout } = await exec("cargo", ["run", "--quiet", "--locked", "--release", "--", "--help"], {
    cwd: RUST_KIT,
  });
  return parseRules(stdout, "cargo-coding-kit");
}

/** Fails when a file does not parse or cannot be read (exit 2). */
export async function lintRust(dir: string, targets: readonly string[] = ["."]): Promise<Found[]> {
  const output = await runAnalyzer(rustBinary(), ["--", ...targets], dir);
  return parseOwnReports(output.stdout, output.stderr, output.code, `${dir}: cargo-coding-kit`);
}
