import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

const VITEST = resolve(import.meta.dirname, "../../coding-kit/node_modules/vitest/vitest.mjs");

/** The files of a pnpm workspace with one package, whose test imports none of the others. */
const FILES = {
  "pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
  "pnpm-workspace.yaml": "packages: [app]\n",
  "README.md": "# App\n",
  "app/package.json": "{}\n",
  "app/src/one.test.ts": 'it("runs", () => {});\n',
};

describe("vitest run --changed with this config", () => {
  let dir: string;

  const git = (...args: readonly string[]): void => {
    const run = spawnSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], {
      cwd: dir,
      encoding: "utf8",
    });
    expect(run.status, run.stderr).toBe(0);
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "vitest-config-"));
    for (const [file, text] of Object.entries(FILES)) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      writeFileSync(join(dir, file), text);
    }
    cpSync(join(import.meta.dirname, "vitest.config.ts"), join(dir, "app/vitest.config.ts"));
    git("init", "-q");
    git("add", ".");
    git("commit", "-q", "-m", "start");
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  // No test imports a lockfile, so without a trigger an updated dependency runs no test, and the run passes.
  it.each([
    ["pnpm-lock.yaml", 1],
    ["pnpm-workspace.yaml", 1],
    ["app/package.json", 1],
    ["README.md", 0],
  ])("after a change to %s runs %i test files", (file, count) => {
    writeFileSync(join(dir, file), "\n", { flag: "a" });
    const args = ["run", "--changed", "--globals", "--passWithNoTests", "--reporter=json", "--outputFile=report.json"];
    const run = spawnSync(process.execPath, [VITEST, ...args], { cwd: join(dir, "app"), encoding: "utf8" });
    expect(run.status, run.stderr).toBe(0);
    const report: unknown = JSON.parse(readFileSync(join(dir, "app/report.json"), "utf8"));
    expect(report).toMatchObject({ numTotalTests: count });
  });
});
