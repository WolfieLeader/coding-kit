import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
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

  it("reports every leaked marker with its dist-relative path", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "check-dist-leak-"));
    dirs.push(dir);
    mkdirSync(path.join(dir, "chunks"));
    writeFileSync(path.join(dir, "chunks/admin.js"), 'fetch("/__authoring/save");\n', "utf8");

    expect(findForbiddenMarkers(dir, ["__authoring", "DEV_BYPASS"])).toStrictEqual([
      { file: path.join("chunks", "admin.js"), marker: "__authoring" },
    ]);
  });
});
