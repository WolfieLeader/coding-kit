import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

export type TlcCommand = {
  readonly kind: "tla-ts" | "tlc";
  readonly program: string;
  readonly baseArgs: readonly string[];
};

/**
 * Where package managers and images put the Java checker. The `tla-ts` package needs no jar, and your lockfile pins it.
 * To download the jar yourself, check it against a SHA-256 that you keep, or take it from a release that GitHub marks
 * immutable. A tag is no pin: `tlaplus/tlaplus` builds the files of its `v1.8.0` release again as `master` moves.
 */
const DEFAULT_JAR_LOCATIONS: readonly string[] = [
  "/usr/local/lib/tla2tools.jar",
  "/opt/homebrew/share/tla2tools.jar",
  "/usr/share/java/tla2tools.jar",
];

/**
 * `tla-ts` exits 0 even when it checks only some of the exported functions, or none: it can't call a generator, or a
 * function whose arguments have no bound, and an assumption that no call meets makes a check say nothing. It prints a
 * line for each. Treat any of them as a failure, so that an unchecked function never passes in CI.
 */
const TLA_TS_SKIP_RE =
  /\btla-ts calls no\b|\btla-ts can't check any export\b|\btla-ts checks \d+ of the \d+ functions\b|\bNo call that tla-ts makes meets what\b/i;

/** Whether PATH has a program of this name. Asked without a shell, so it works on Windows too. */
export function commandExists(name: string, env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  const endings = process.platform === "win32" ? (env["PATHEXT"] ?? ".EXE;.CMD;.BAT").split(";") : [""];
  const folders = (env["PATH"] ?? "").split(delimiter).filter((folder) => folder !== "");
  return folders.some((folder) => endings.some((ending) => isProgram(join(folder, name + ending))));
}

function isProgram(file: string): boolean {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

function findLocalBin(name: string, startDirs: readonly string[]): string | null {
  for (const start of startDirs) {
    let dir = resolve(start);
    for (let depth = 0; depth < 8; depth += 1) {
      const candidate = join(dir, "node_modules", ".bin", name);
      if (existsSync(candidate)) {
        return candidate;
      }
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return null;
}

export function resolveTlcCommand(env: Readonly<Record<string, string | undefined>> = process.env): TlcCommand | null {
  const localTla = findLocalBin("tla", [process.cwd(), dirname(fileURLToPath(import.meta.url))]);
  if (localTla !== null) {
    return { kind: "tla-ts", program: localTla, baseArgs: [] };
  }

  if (commandExists("tla", env)) {
    return { kind: "tla-ts", program: "tla", baseArgs: [] };
  }

  if (commandExists("tlc", env)) {
    return { kind: "tlc", program: "tlc", baseArgs: [] };
  }

  const jarCandidates = [
    ...(env["TLA2TOOLS_JAR"] !== undefined ? [env["TLA2TOOLS_JAR"]] : []),
    ...DEFAULT_JAR_LOCATIONS,
  ];
  const jarPath = jarCandidates.find((candidate) => candidate.length > 0 && existsSync(candidate));
  if (jarPath !== undefined && commandExists("java", env)) {
    return {
      kind: "tlc",
      program: "java",
      baseArgs: ["-XX:+UseParallelGC", "-cp", jarPath, "tlc2.TLC"],
    };
  }

  return null;
}

/** Pin the digest independently of the download. Never run a partial or unverified cache entry. */
export async function ensureTlaJar(
  pin: { readonly url: string; readonly sha256: string },
  path: string,
  download: (url: string) => Promise<Response> = (url) => fetch(url, { signal: AbortSignal.timeout(60_000) }),
): Promise<string> {
  const matches = (data: Uint8Array): boolean => createHash("sha256").update(data).digest("hex") === pin.sha256;
  if (existsSync(path) && matches(readFileSync(path))) return path;
  const response = await download(pin.url);
  if (!response.ok) throw new Error(`TLC download failed with HTTP ${String(response.status)}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!matches(bytes)) throw new Error("TLC jar checksum mismatch");
  mkdirSync(dirname(path), { recursive: true });
  const temp = mkdtempSync(join(dirname(path), "tlc-"));
  try {
    const jar = join(temp, "tools.jar");
    writeFileSync(jar, bytes);
    renameSync(jar, path);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  return path;
}

/** The files in `cwd` and below it that changed, with their full paths. */
export function changedFilesSince(base: string, cwd = process.cwd()): readonly string[] | undefined {
  if (base === "") return undefined;
  const paths: string[] = [];
  for (const args of [
    // `--relative` starts each path at `cwd`, as `ls-files` does, and not at the top of the repository.
    ["diff", "-z", "--name-only", "--relative", "--no-renames", "--merge-base", base, "--"],
    ["ls-files", "-z", "--others", "--exclude-standard"],
  ]) {
    const result = spawnSync("git", args, { cwd, encoding: "utf8" });
    if (result.status !== 0) return undefined;
    paths.push(
      ...result.stdout
        .split("\0")
        .filter(Boolean)
        .map((file) => resolve(cwd, file)),
    );
  }
  return paths;
}

/** Module.tla, Module.cfg, Module.variant.cfg and Module.tla.ts all belong to Module. */
function moduleOf(file: string): string {
  return basename(file).split(".")[0] ?? "";
}

function modelOf(config: string): string {
  return join(dirname(config), `${moduleOf(config)}.tla`);
}

/** `EXTENDS A, B` and `INSTANCE A` in TLA+, and `from "./A.tla.ts"` in TypeScript. */
const USES_RE = /\b(?:EXTENDS|INSTANCE)\s+(\w+(?:\s*,\s*\w+)*)|\b(?:from|import)\s*(?:\(\s*)?["'](\.\.?\/[^"']+)["']/g;

/** The modules that any of these files takes in, following helper modules transitively. */
function usedModules(files: readonly string[]): ReadonlySet<string> {
  const seen = new Set<string>();
  const used = new Set<string>();
  const queue = files.map((file) => resolve(file));
  while (queue.length > 0) {
    const file = queue.pop();
    if (file === undefined || seen.has(file)) continue;
    seen.add(file);
    for (const [, names, rel] of readFileSync(file, "utf8").matchAll(USES_RE)) {
      if (names !== undefined) {
        for (const name of names.split(/\s*,\s*/)) {
          used.add(name);
          const dep = join(dirname(file), `${name}.tla`);
          if (!seen.has(dep) && statSync(dep, { throwIfNoEntry: false })?.isFile() === true) queue.push(dep);
        }
      } else if (rel !== undefined) {
        used.add(moduleOf(rel));
        const dep = resolve(dirname(file), rel);
        if (!seen.has(dep) && statSync(dep, { throwIfNoEntry: false })?.isFile() === true) queue.push(dep);
      }
    }
  }
  return used;
}

/**
 * The changed models. All of them run when the change can reach others: a module that a model takes in, or any other
 * file beside them, such as a helper or a model that is gone.
 */
export function specsToRun(specs: readonly string[], changed: readonly string[] | undefined): readonly string[] {
  if (!changed || changed.some((path) => basename(path) === "verify-tla.ts")) return specs;
  const known = new Set(specs.map((spec) => resolve(spec)));
  const folders = new Set([...known].map((spec) => dirname(spec)));
  const used = usedModules(specs);
  const selected = new Set<string>();
  for (const file of changed.map((path) => resolve(path))) {
    const spec = file.endsWith(".cfg") ? modelOf(file) : file;
    const isAlone = known.has(spec) && (file !== spec || !used.has(moduleOf(spec)));
    if (!isAlone && folders.has(dirname(file))) return specs;
    selected.add(spec);
  }
  return specs.filter((spec) => selected.has(resolve(spec)));
}

/** Every model of a folder. A module without a config that a model takes in is checked with that model. */
export function findTlaSpecs(dir: string): readonly string[] {
  const files = readdirSync(dir)
    .toSorted()
    .map((entry) => join(dir, entry));
  const specs = files.filter((file) => file.endsWith(".tla") || file.endsWith(".tla.ts"));
  const configs = files.filter((file) => file.endsWith(".cfg"));
  for (const file of configs) {
    if (!specs.includes(modelOf(file))) throw new Error(`Orphan config: ${file}`);
  }
  const models = new Set(configs.map(modelOf));
  const used = usedModules(specs);
  return specs.filter((spec) => spec.endsWith(".ts") || models.has(spec) || !used.has(moduleOf(spec)));
}

export function evaluateTlaTsOutput(
  exitCode: number,
  output: string,
): { readonly ok: boolean; readonly output: string } {
  if (exitCode !== 0) {
    return { ok: false, output };
  }
  if (TLA_TS_SKIP_RE.test(output)) {
    return {
      ok: false,
      output: `${output}\nverify-tla: tla-ts did not check every exported function, and the lines above say why. Give each argument a bounded literal type, and export only what it should call.`,
    };
  }
  return { ok: true, output };
}

export function runTlcSpec(tlc: TlcCommand, specPath: string): { readonly ok: boolean; readonly output: string } {
  if (tlc.kind === "tla-ts" && specPath.endsWith(".tla.ts")) {
    const res = spawnSync(tlc.program, [...tlc.baseArgs, specPath], {
      cwd: dirname(specPath),
      encoding: "utf8",
      stdio: "pipe",
    });
    const output = [res.stdout, res.stderr].filter(Boolean).join("\n");
    return evaluateTlaTsOutput(res.status ?? 1, output);
  }

  if (specPath.endsWith(".tla.ts")) {
    return {
      ok: false,
      output: `cannot check TypeScript TLA+ spec ${basename(specPath)} with Java TLC; install \`tla\` (\`tla-ts\`) instead`,
    };
  }

  const configs = readdirSync(dirname(specPath))
    .toSorted()
    .filter((name) => name.endsWith(".cfg") && modelOf(name) === basename(specPath));
  if (configs.length === 0) return { ok: false, output: `missing matching config file for ${specPath}` };
  const results = configs.map((config) => runConfig(tlc, resolve(specPath), config));
  return { ok: results.every((result) => result.ok), output: results.map(({ output }) => output).join("\n") };
}

function runConfig(
  tlc: TlcCommand,
  specPath: string,
  cfgPath: string,
): { readonly ok: boolean; readonly output: string } {
  const metaDir = mkdtempSync(join(tmpdir(), "tlc-meta-"));
  try {
    const args = [...tlc.baseArgs, "-workers", "auto", "-cleanup", "-metadir", metaDir, "-config", cfgPath, specPath];
    const res = spawnSync(tlc.program, args, {
      cwd: dirname(specPath),
      encoding: "utf8",
      stdio: "pipe",
    });
    const output = [res.stdout, res.stderr].filter(Boolean).join("\n");
    return { ok: res.status === 0, output: `${cfgPath}: ${res.error?.message ?? output}` };
  } finally {
    rmSync(metaDir, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const dirArg = process.argv.slice(2).find((arg) => arg.startsWith("--dir="));
  const targetDir = resolve(
    dirArg !== undefined ? dirArg.slice("--dir=".length) : dirname(fileURLToPath(import.meta.url)),
  );

  const all = findTlaSpecs(targetDir);
  if (all.length === 0) {
    console.error(`verify-tla: no *.tla or *.tla.ts specs found in ${targetDir}`);
    process.exit(1);
  }

  // This script can be in another folder than the models, and a change of it counts for all of them.
  const base = process.env["VERIFY_TLA_BASE"] ?? "";
  const changes = [targetDir, import.meta.dirname].map((dir) => changedFilesSince(base, dir));
  const specs = specsToRun(all, changes.every((files) => files !== undefined) ? changes.flat() : undefined);
  if (specs.length === 0) {
    console.log("verify-tla: no changed models");
    return;
  }
  const preferred = resolveTlcCommand();
  let modelChecker = preferred;
  if (specs.some((spec) => spec.endsWith(".tla")) && process.argv.includes("--download-tlc")) {
    const pin = {
      url: "https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar",
      sha256: "936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88",
    };
    const jar = await ensureTlaJar(pin, join(homedir(), ".cache", "tlc", pin.sha256 + ".jar"));
    modelChecker = { kind: "tlc", program: "java", baseArgs: ["-XX:+UseParallelGC", "-cp", jar, "tlc2.TLC"] };
  }

  let failed = 0;
  for (const spec of specs) {
    const tlc = spec.endsWith(".tla.ts") ? preferred : modelChecker;
    if (!tlc)
      throw new Error(
        `No checker for ${basename(spec)}. Install tla-ts for TypeScript, or TLC / --download-tlc for Java.`,
      );
    const result = runTlcSpec(tlc, spec);
    const label = basename(spec);
    if (result.ok) {
      console.log(`ok    ${tlc.kind} ${label}`);
    } else {
      failed += 1;
      console.error(`FAIL  ${tlc.kind} ${label}`);
      for (const line of result.output.trimEnd().split("\n")) {
        console.error(`  ${line}`);
      }
    }
  }

  if (failed > 0) {
    process.exit(1);
  }
}

if (import.meta.main) {
  await main();
}
