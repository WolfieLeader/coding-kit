import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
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
 * `tla-ts` (`npm` package `tla`) exits 0 even when it skips exported functions (`async`, `any`,
 * or >1M argument combinations) as long as at least one other function ran. Treat any skip line
 * as a hard failure so unchecked functions never pass silently in CI.
 */
const TLA_TS_SKIP_RE = /\btla-ts calls no\b/i;

function commandExists(name: string): boolean {
  const res = spawnSync("sh", ["-c", `command -v "$1" >/dev/null 2>&1`, "_", name]);
  return res.status === 0;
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

  if (commandExists("tla")) {
    return { kind: "tla-ts", program: "tla", baseArgs: [] };
  }

  if (commandExists("tlc")) {
    return { kind: "tlc", program: "tlc", baseArgs: [] };
  }

  const jarCandidates = [
    ...(env["TLA2TOOLS_JAR"] !== undefined ? [env["TLA2TOOLS_JAR"]] : []),
    ...DEFAULT_JAR_LOCATIONS,
  ];
  const jarPath = jarCandidates.find((candidate) => candidate.length > 0 && existsSync(candidate));
  if (jarPath !== undefined && commandExists("java")) {
    return {
      kind: "tlc",
      program: "java",
      baseArgs: ["-XX:+UseParallelGC", "-cp", jarPath, "tlc2.TLC"],
    };
  }

  return null;
}

export function findTlaSpecs(dir: string): readonly string[] {
  return readdirSync(dir)
    .filter((entry) => entry.endsWith(".tla") || entry.endsWith(".tla.ts"))
    .toSorted()
    .map((entry) => join(dir, entry));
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
      output: `${output}\nverify-tla: tla-ts skipped one or more exported functions ("tla-ts calls no ..."); make checked transitions synchronous with bounded literal types.`,
    };
  }
  return { ok: true, output };
}

export function runTlcSpec(tlc: TlcCommand, specPath: string): { readonly ok: boolean; readonly output: string } {
  if (tlc.kind === "tla-ts") {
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

  const cfgPath = specPath.replace(/\.tla$/, ".cfg");
  if (!existsSync(cfgPath)) {
    return { ok: false, output: `missing matching config file: ${cfgPath}` };
  }

  const metaDir = mkdtempSync(join(tmpdir(), "tlc-meta-"));
  try {
    const args = [...tlc.baseArgs, "-workers", "auto", "-cleanup", "-metadir", metaDir, "-config", cfgPath, specPath];
    const res = spawnSync(tlc.program, args, {
      cwd: dirname(specPath),
      encoding: "utf8",
      stdio: "pipe",
    });
    const output = [res.stdout, res.stderr].filter(Boolean).join("\n");
    return { ok: res.status === 0, output };
  } finally {
    rmSync(metaDir, { recursive: true, force: true });
  }
}

function main(): void {
  const dirArg = process.argv.slice(2).find((arg) => arg.startsWith("--dir="));
  const targetDir = resolve(
    dirArg !== undefined ? dirArg.slice("--dir=".length) : dirname(fileURLToPath(import.meta.url)),
  );

  const specs = findTlaSpecs(targetDir);
  if (specs.length === 0) {
    console.error(`verify-tla: no *.tla or *.tla.ts specs found in ${targetDir}`);
    process.exit(1);
  }

  const tlc = resolveTlcCommand();
  if (tlc === null) {
    console.error(
      "verify-tla: neither `tla` (`tla-ts`) nor `tlc` / TLA2TOOLS_JAR found. Install `tla` or TLC to run formal checks, and check a downloaded tla2tools.jar against a SHA-256: the files of its v1.8.0 release change.",
    );
    process.exit(1);
  }

  let failed = 0;
  for (const spec of specs) {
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
  main();
}
