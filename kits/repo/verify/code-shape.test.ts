import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import {
  FILE_FAIL,
  FILE_WARN,
  evaluateCodeShape,
  isSourceFile,
  isTestFile,
  parseExceptions,
  ratchetExceptions,
} from "./code-shape.ts";

function repeatLines(count: number): string {
  return Array.from({ length: count }, (_, i) => `export const x${String(i)} = ${String(i)};`).join("\n") + "\n";
}

describe("code-shape ratcheting file-size guard", () => {
  it("fails source files over the hard ceiling and warns over the soft threshold", () => {
    const files = new Map<string, string>([
      ["src/ok.ts", repeatLines(200)],
      ["src/warn.ts", repeatLines(FILE_WARN + 5)],
      ["src/too-big.ts", repeatLines(FILE_FAIL + 10)],
      ["src/generated/client.gen.ts", repeatLines(FILE_FAIL + 500)],
    ]);

    const report = evaluateCodeShape(files);
    expect(report.sources).toBe(3);
    expect(report.files).toStrictEqual([
      { path: "src/too-big.ts", lines: FILE_FAIL + 10, fails: true },
      { path: "src/warn.ts", lines: FILE_WARN + 5, fails: false },
    ]);
  });

  it.each([
    "e2e/orders.ts",
    "web/orders.e2e.ts",
    "web/orders.spec.jsx",
    "src/orders_test.rs",
    "tests/test_pay.py",
    "src/pay_test.py",
    "src/test_pay.py",
  ])("warns about a long test, and fails none: %s", (file) => {
    expect(isTestFile(file)).toBe(true);
    expect(evaluateCodeShape(new Map([[file, repeatLines(FILE_FAIL + 10)]])).tests).toHaveLength(1);
  });

  it("tells source from what a build writes, and reads a folder of source with the name of one", () => {
    const source = [
      "src/a.js",
      "src/a.mjs",
      "src/a.jsx",
      "src/a.py",
      "src/out/a.ts",
      "internal/build/a.go",
      "apps/web/src/dist/a.ts",
    ];
    expect(source.filter((file) => !isSourceFile(file) || isTestFile(file))).toStrictEqual([]);
    const built = [
      "dist/a.js",
      "target/debug/a.rs",
      "apps/web/dist/a.js",
      "packages/@acme/ui/build/a.js",
      "vendor/a/a.go",
      "src/a.gen.ts",
      "src/client.min.js",
    ];
    expect(built.filter(isSourceFile)).toStrictEqual([]);
  });

  it("allows files within their ratcheted ceiling and fails if they grow above it", () => {
    const exceptions = parseExceptions("# comment\nsrc/legacy.ts 1600\n");

    const okReport = evaluateCodeShape(new Map([["src/legacy.ts", repeatLines(1600)]]), exceptions);
    expect(okReport.excepted).toBe(1);
    expect(okReport.files).toStrictEqual([]);

    const grownReport = evaluateCodeShape(new Map([["src/legacy.ts", repeatLines(1601)]]), exceptions);
    expect(grownReport.files).toStrictEqual([{ path: "src/legacy.ts", lines: 1601, fails: true }]);
  });

  it("ratchets ceilings strictly downward unless allowRaise is set", () => {
    const existing = new Map<string, number>([
      ["src/shrank.ts", 1800],
      ["src/grew.ts", 1600],
    ]);
    const current = new Map<string, number>([
      ["src/shrank.ts", 1650],
      ["src/grew.ts", 1700],
      ["src/new-offender.ts", 1550],
    ]);

    const ratcheted = ratchetExceptions(current, existing, false);
    expect([...ratcheted.entries()]).toStrictEqual([
      ["src/shrank.ts", 1650],
      ["src/grew.ts", 1600],
    ]);

    const raised = ratchetExceptions(current, existing, true);
    expect(raised.get("src/new-offender.ts")).toBe(1550);
    expect(raised.get("src/grew.ts")).toBe(1700);
  });
});

describe("code-shape on a repository", () => {
  const dir = mkdtempSync(join(tmpdir(), "coding-kit-shape-"));
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const run = (...args: readonly string[]) =>
    spawnSync(process.execPath, [join(import.meta.dirname, "code-shape.ts"), ...args], { cwd: dir, encoding: "utf8" });

  it("needs no list of exceptions, holds the one that it writes, and passes a file that is gone", () => {
    writeFileSync(join(dir, "big.ts"), repeatLines(FILE_FAIL + 10));
    writeFileSync(join(dir, "gone.ts"), repeatLines(FILE_FAIL + 10));
    mkdirSync(join(dir, "old"));
    writeFileSync(join(dir, "old/gone.ts"), repeatLines(FILE_FAIL + 10));
    mkdirSync(join(dir, "scripts"));
    spawnSync("git", ["init", "--quiet"], { cwd: dir });
    spawnSync("git", ["add", "--all"], { cwd: dir });
    rmSync(join(dir, "gone.ts"));
    rmSync(join(dir, "old"), { recursive: true });
    writeFileSync(join(dir, "old"), "a file now");

    expect(run()).toMatchObject({ status: 1, stdout: `FAIL   ${String(FILE_FAIL + 10)} lines  big.ts\n` });
    expect(run("--update-exceptions", "--allow-raise")).toMatchObject({ status: 0, stderr: "" });
    expect(run()).toMatchObject({ status: 0, stdout: "" });
    writeFileSync(join(dir, "big.ts"), repeatLines(FILE_FAIL + 11));
    expect(run().status).toBe(1);

    // Git doesn't know a new file yet, and ignores one that it is told to.
    writeFileSync(join(dir, "new.ts"), repeatLines(FILE_FAIL + 20));
    writeFileSync(join(dir, "cache.ts"), repeatLines(FILE_FAIL + 20));
    writeFileSync(join(dir, ".gitignore"), "cache.ts\n");
    expect(run().stdout).toContain("new.ts");
    expect(run().stdout).not.toContain("cache.ts");
  });
});
