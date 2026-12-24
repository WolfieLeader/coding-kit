// Copy-and-adapt zero-bailout React Compiler coverage gate.
//
// Wire with `oxc-transform-react` in your Vitest suite so every component and hook stays compiled:
// call `collectReactSourceFiles(root)` and pass the result to
// `findReactCompilerBailouts(files, readSource, transform)`, then assert `bailouts` is empty.
import { readdirSync } from "node:fs";

export interface CompilerDiagnostic {
  readonly codeframe?: string | null;
  readonly message: string;
}

export interface CompilerResult {
  readonly errors: readonly CompilerDiagnostic[];
}

export interface ReactCompilerOptions {
  readonly jsx: {
    readonly runtime: "automatic";
    readonly development: false;
    readonly refresh: false;
  };
  readonly reactCompiler: {
    readonly reportDiagnostics: true;
  };
}

export type ReactCompilerTransform = (
  filePath: string,
  source: string,
  options: ReactCompilerOptions,
) => CompilerResult | Promise<CompilerResult>;

const COMPILER_OPTIONS: ReactCompilerOptions = {
  jsx: { runtime: "automatic", development: false, refresh: false },
  reactCompiler: { reportDiagnostics: true },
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

/** Runs `compile` on each file and returns every React Compiler bail-out diagnostic as `file: detail`. */
export async function findReactCompilerBailouts(
  files: readonly string[],
  readSource: (relativePath: string) => string,
  compile: ReactCompilerTransform,
): Promise<readonly string[]> {
  const results = await Promise.all(
    files.map(async (file) => {
      const { errors } = await compile(file, readSource(file), COMPILER_OPTIONS);
      return errors.map((error) => `${file}: ${error.codeframe ?? error.message}`);
    }),
  );
  return results.flat();
}
