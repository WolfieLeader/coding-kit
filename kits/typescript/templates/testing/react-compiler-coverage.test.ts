import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  collectReactSourceFiles,
  findReactCompilerBailouts,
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

  it("reports compiler bail-outs and passes when every file compiles cleanly", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ck-rc-diag-"));
    try {
      writeFileSync(join(dir, "Good.tsx"), "export function Good() { return <p>ok</p>; }\n");
      writeFileSync(join(dir, "Bad.tsx"), "export function Bad() { eval('1'); return <p>no</p>; }\n");

      const fakeCompile: ReactCompilerTransform = (filePath, source, options) => {
        expect(options.reactCompiler.reportDiagnostics).toBe(true);
        return source.includes("eval(")
          ? {
              errors: [{ message: "Bailout: unsupported eval call", codeframe: `${filePath}:1 eval` }],
            }
          : { errors: [] };
      };

      const read = (rel: string): string => readFileSync(join(dir, rel), "utf8");
      const bad = await findReactCompilerBailouts(["Good.tsx", "Bad.tsx"], read, fakeCompile);
      expect(bad).toStrictEqual(["Bad.tsx: Bad.tsx:1 eval"]);

      const good = await findReactCompilerBailouts(["Good.tsx"], read, fakeCompile);
      expect(good).toStrictEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
