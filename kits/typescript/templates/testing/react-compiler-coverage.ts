// Copy-and-adapt zero-bailout React Compiler coverage gate.
//
// Wire with `oxc-transform-react` 0.162.0 or later in your Vitest suite so every component and hook stays compiled:
// call `collectReactSourceFiles(root)` and pass the result to
// `findReactCompilerBailouts(files, readSource, transform)`, then assert `bailouts` is empty.
//
// `reportCompilationOutcomes` came with 0.162.0. An older release leaves the outcomes out, and each file fails here.
// Astro: `@astrojs/react` 7.1.11 asks for `oxc-transform-react` below 0.157.0, so this gate can't run on the release
// that its build uses. Install the newer one under another name for this test alone, until that range moves.
import { readdirSync } from "node:fs";

export interface CompilerDiagnostic {
  readonly codeframe?: string | null;
  readonly message: string;
}

/** What the compiler did with one component or hook. */
export interface CompilationOutcome {
  readonly kind: "analyzed" | "bailout" | "compiled" | "optedOut" | "skipped";
  readonly reason: string | null;
}

export interface CompilerResult {
  readonly errors: readonly CompilerDiagnostic[];
  readonly compilationOutcomes?: readonly CompilationOutcome[];
}

export interface ReactCompilerOptions {
  readonly jsx: {
    readonly runtime: "automatic";
    readonly development: false;
    readonly refresh: false;
  };
  readonly reactCompiler: {
    readonly reportDiagnostics: true;
    readonly reportCompilationOutcomes: true;
  };
}

export type ReactCompilerTransform = (
  filePath: string,
  source: string,
  options: ReactCompilerOptions,
) => CompilerResult | Promise<CompilerResult>;

const COMPILER_OPTIONS: ReactCompilerOptions = {
  jsx: { runtime: "automatic", development: false, refresh: false },
  reactCompiler: { reportDiagnostics: true, reportCompilationOutcomes: true },
};

const TEST_SEGMENT = /^(?:tests|__tests__)$/;
const TEST_FILE = /\.(?:test|spec)\.[cm]?tsx?$/;

/** Returns relative `.ts`/`.tsx` paths under `rootDir`, skipping declarations, generated files, and tests. */
export function collectReactSourceFiles(rootDir: string): readonly string[] {
  const entries = readdirSync(rootDir, { recursive: true, encoding: "utf8" });
  return entries
    .map((entry) => entry.replaceAll("\\", "/"))
    .filter((rel) => {
      if (!/\.tsx?$/.test(rel) || rel.endsWith(".d.ts") || rel.endsWith(".gen.ts") || TEST_FILE.test(rel)) {
        return false;
      }
      return !rel.split("/").some((segment) => TEST_SEGMENT.test(segment));
    })
    .toSorted();
}

/** What went wrong in one file. A `"use no memo"` gives no diagnostic, and only the outcome tells of it. */
function problemsOf({ errors, compilationOutcomes }: CompilerResult): readonly string[] {
  const told = new Set(errors.map(({ message }) => message));
  const outcomes = (compilationOutcomes ?? [])
    .filter(({ kind, reason }) => kind !== "compiled" && !told.has(reason ?? ""))
    .map(({ kind, reason }) => `${kind} (${reason ?? "no reason given"})`);
  const problems = [...errors.map(({ codeframe, message }) => codeframe ?? message), ...outcomes];
  return problems.length === 0 && compilationOutcomes === undefined
    ? ["the compiler reported no outcomes; use `oxc-transform-react` 0.162.0 or later"]
    : problems;
}

/** Runs `compile` on each file and returns every component and hook it didn't compile as `file: detail`. */
export async function findReactCompilerBailouts(
  files: readonly string[],
  readSource: (relativePath: string) => string,
  compile: ReactCompilerTransform,
): Promise<readonly string[]> {
  if (files.length === 0) return ["No files to compile: check the folder that the files come from."];
  const results = await Promise.all(
    files.map(async (file) => {
      const result = await compile(file, readSource(file), COMPILER_OPTIONS);
      return problemsOf(result).map((problem) => `${file}: ${problem}`);
    }),
  );
  return results.flat();
}
