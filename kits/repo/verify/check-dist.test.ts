import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { findForbiddenMarkers } from "./check-dist.ts";

describe("check-dist production bundle leak guard", () => {
  const dirs: string[] = [];

  afterEach(() => {
    while (dirs.length > 0) {
      const dir = dirs.pop();
      if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
    }
  });

  it("passes when built output contains no forbidden dev markers", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "check-dist-clean-"));
    dirs.push(dir);
    mkdirSync(path.join(dir, "assets"));
    writeFileSync(path.join(dir, "assets/app.js"), 'export const status = "ok";\n', "utf8");

    expect(findForbiddenMarkers(dir, ["__authoring", "DEV_BYPASS"])).toStrictEqual([]);
  });

  it("finds a marker that a minifier keeps, in a string", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "check-dist-min-"));
    dirs.push(dir);
    writeFileSync(
      path.join(dir, "app.js"),
      'function e(e,t){e.get("key")==="DEV_ADMIN_BYPASS:letmein"&&t("admin")}',
      "utf8",
    );

    expect(findForbiddenMarkers(dir)).toStrictEqual([{ file: "app.js", marker: "DEV_ADMIN_BYPASS" }]);
  });

  it("reports every leaked marker with its dist-relative path", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "check-dist-leak-"));
    dirs.push(dir);
    mkdirSync(path.join(dir, "chunks"));
    writeFileSync(path.join(dir, "chunks/admin.js"), 'fetch("/__authoring/save");\n', "utf8");

    expect(findForbiddenMarkers(dir, ["__authoring", "DEV_BYPASS"])).toStrictEqual([
      { file: path.join("chunks", "admin.js"), marker: "__authoring" },
    ]);
  });

  it.skipIf(process.platform === "win32")("reads each file once, wherever links lead", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "check-dist-links-"));
    dirs.push(dir);
    mkdirSync(path.join(dir, "dist/assets"), { recursive: true });
    writeFileSync(path.join(dir, "dist/assets/app.js"), 'const a = "__authoring";\n');
    writeFileSync(path.join(dir, "shared.js"), 'const a = "__authoring";\n');
    symlinkSync("..", path.join(dir, "dist/assets/up"));
    symlinkSync("gone.js", path.join(dir, "dist/broken.js"));
    symlinkSync("self.js", path.join(dir, "dist/self.js"));
    symlinkSync("../shared.js", path.join(dir, "dist/linked.js"));
    expect(findForbiddenMarkers(path.join(dir, "dist"))).toStrictEqual([
      { file: path.join("assets", "app.js"), marker: "__authoring" },
      { file: "linked.js", marker: "__authoring" },
    ]);
  });

  it("fails on a folder with no file in it, since a build that wrote nothing leaks nothing", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "check-dist-empty-"));
    dirs.push(dir);
    const run = () =>
      spawnSync(process.execPath, [path.join(import.meta.dirname, "check-dist.ts"), dir], { encoding: "utf8" });
    const said = `FAIL  check-dist: no files in ${dir}\n`;
    rmSync(dir, { recursive: true });
    expect(run()).toMatchObject({ status: 1, stderr: said });
    mkdirSync(path.join(dir, "assets"), { recursive: true });
    expect(run()).toMatchObject({ status: 1, stderr: `FAIL  check-dist: no files in ${dir}\n` });

    writeFileSync(path.join(dir, "assets/app.js"), "export {};\n", "utf8");
    expect(run()).toMatchObject({ status: 0, stdout: `ok    check-dist (${dir}, 1 file(s))\n` });
  });
});
