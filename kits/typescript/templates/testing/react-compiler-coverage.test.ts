import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  collectReactSourceFiles,
  findReactCompilerBailouts,
  type CompilerResult,
  type ReactCompilerTransform,
} from "./react-compiler-coverage.ts";

describe("react-compiler-coverage", () => {
  it("collects component and hook files while skipping tests, declarations, and generated files", () => {
    const dir = mkdtempSync(join(tmpdir(), "ck-rc-cov-"));
    try {
      mkdirSync(join(dir, "components"), { recursive: true });
      mkdirSync(join(dir, "tests"), { recursive: true });
      mkdirSync(join(dir, "__tests__"), { recursive: true });
      writeFileSync(join(dir, "components/Button.tsx"), "export function Button() { return <button />; }\n");
      writeFileSync(join(dir, "components/useCount.ts"), "export function useCount() { return 1; }\n");
      writeFileSync(join(dir, "components/Button.test.tsx"), "export {};\n");
      writeFileSync(join(dir, "routeTree.gen.ts"), "export {};\n");
      writeFileSync(join(dir, "env.d.ts"), "export {};\n");
      writeFileSync(join(dir, "tests/helper.ts"), "export {};\n");
      writeFileSync(join(dir, "__tests__/spec.tsx"), "export {};\n");

      expect(collectReactSourceFiles(dir)).toStrictEqual(["components/Button.tsx", "components/useCount.ts"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  /** What `oxc-transform-react` 0.164.0 answers to the source next to each. */
  const RESULTS: Readonly<Record<string, CompilerResult>> = {
    // export function Good() { return <p>ok</p>; }
    "Good.tsx": { errors: [], compilationOutcomes: [{ kind: "compiled", reason: null }] },
    // export function Bad() { eval('1'); return <p>no</p>; }
    "Bad.tsx": {
      errors: [{ message: "The 'eval' function is not supported", codeframe: "Bad.tsx:1 eval" }],
      compilationOutcomes: [{ kind: "bailout", reason: "The 'eval' function is not supported" }],
    },
    // export function Off() { "use no memo"; return <p>no</p>; }
    "Off.tsx": { errors: [], compilationOutcomes: [{ kind: "optedOut", reason: "use no memo" }] },
    // "use no memo"; export function OffModule() { return <p>no</p>; }
    "OffModule.tsx": { errors: [], compilationOutcomes: [{ kind: "optedOut", reason: "Module opt-out directive" }] },
    // export const add = (a: number, b: number): number => a + b;
    "add.ts": { errors: [], compilationOutcomes: [] },
    // export function Broken( {
    "Broken.tsx": { errors: [{ message: "Expected `}` but found `EOF`" }] },
  };
  const read = (file: string): string => `the source of ${file}`;
  const recorded: ReactCompilerTransform = (file, _source, options) => {
    expect(options.reactCompiler).toStrictEqual({ reportDiagnostics: true, reportCompilationOutcomes: true });
    return RESULTS[file] ?? { errors: [] };
  };
  const FOUND = [
    ["Bad.tsx", /^Bad\.tsx: .*eval/s],
    ["Off.tsx", /^Off\.tsx: optedOut \(use no memo\)$/],
    ["OffModule.tsx", /^OffModule\.tsx: optedOut \(Module opt-out directive\)$/],
    ["Broken.tsx", /^Broken\.tsx: /],
  ] as const;

  it("passes when every component compiles, and a file without one", async () => {
    await expect(findReactCompilerBailouts(["Good.tsx", "add.ts"], read, recorded)).resolves.toStrictEqual([]);
  });

  it.each(FOUND)("reports %s once", async (file, expected) => {
    const found = await findReactCompilerBailouts(["Good.tsx", file], read, recorded);
    expect(found).toStrictEqual([expect.stringMatching(expected)]);
  });

  it("reports what the compiler skipped without a diagnostic or a reason", async () => {
    const skipped = (): CompilerResult => ({ errors: [], compilationOutcomes: [{ kind: "skipped", reason: null }] });
    await expect(findReactCompilerBailouts(["Good.tsx"], read, skipped)).resolves.toStrictEqual([
      "Good.tsx: skipped (no reason given)",
    ]);
  });

  it("fails when it has no files, or a compiler that says nothing about its functions", async () => {
    await expect(findReactCompilerBailouts([], read, recorded)).resolves.toStrictEqual([
      expect.stringContaining("No files to compile"),
    ]);
    // `oxc-transform-react` before 0.162.0.
    await expect(findReactCompilerBailouts(["Good.tsx"], read, () => ({ errors: [] }))).resolves.toStrictEqual([
      expect.stringContaining("Good.tsx: the compiler reported no outcomes"),
    ]);
  });
});
