import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { smokeTarball } from "./smoke-tarball.ts";

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** An unpacked package with as many rules, and without one of its files. */
function unpacked(ruleCount: number, missing?: string): string {
  const dir = mkdtempSync(join(tmpdir(), "smoke-"));
  dirs.push(dir);
  const files = {
    "dist/index.mjs":
      'export const defineCodingKitConfig = () => ({ settings: { "coding-kit": { managed: true } } });\n',
    "dist/plugin/index.mjs": `export const codingKitPlugin = { rules: { ...Array(${String(ruleCount)}).fill({}) } };\n`,
    "dist/bin/coding-kit.mjs": "",
    "dist/tsconfig/effect.json": "{}",
    "docs/opengrep.md": "",
    "docs/rules/README.md": "",
    "opengrep/request-input.yaml": "",
    "skills/coding-kit/SKILL.md": "",
  };
  for (const [file, text] of Object.entries(files)) {
    if (file === missing) continue;
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  return dir;
}

describe("smokeTarball", () => {
  it("counts the rules of a whole package", async () => {
    await expect(smokeTarball(unpacked(100))).resolves.toBe(100);
  });

  it("refuses a package that lost rules", async () => {
    await expect(smokeTarball(unpacked(99))).rejects.toThrow("rules=99");
  });

  it.each([
    "dist/bin/coding-kit.mjs",
    "dist/tsconfig/effect.json",
    "docs/opengrep.md",
    "docs/rules/README.md",
    "opengrep/request-input.yaml",
    "skills/coding-kit/SKILL.md",
  ])("refuses a package without %s", async (file) => {
    await expect(smokeTarball(unpacked(100, file))).rejects.toThrow(`${file} is missing`);
  });
});
