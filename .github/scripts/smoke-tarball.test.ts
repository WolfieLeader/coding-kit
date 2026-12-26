import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { smokeTarball } from "./smoke-tarball.ts";

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** The entries of `package.json`, as the real one has them. */
const ENTRIES = {
  ".": { import: "./dist/index.mjs" },
  "./architecture": { import: "./dist/architecture/index.mjs" },
  "./plugin": { import: "./dist/plugin/index.mjs" },
  "./vite-plus": { import: "./dist/vite-plus/index.mjs" },
};

/** An unpacked package with as many rules, and without one of its files, or with another text in some. */
function unpacked(ruleCount: number, missing?: string, changed: Readonly<Record<string, string>> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "smoke-"));
  dirs.push(root);
  const dir = join(root, "node_modules", "coding-kit");
  const files = {
    "package.json": JSON.stringify({ exports: ENTRIES }),
    "dist/index.mjs":
      'export const defineCodingKitConfig = () => ({ settings: { "coding-kit": { managed: true } } });\n',
    "dist/plugin/index.mjs": `export const codingKitPlugin = { rules: { ...Array(${String(ruleCount)}).fill({}) } };\n`,
    // The real one imports these two peers, which the tarball doesn't hold.
    "dist/architecture/index.mjs":
      'import "oxc-parser";\nimport "oxc-resolver";\nexport function checkArchitecture() { return []; }\n',
    "dist/vite-plus/index.mjs":
      'export const defineVitePlusCodingKit = () => ({ lint: { settings: { "coding-kit": { managed: true } } }, fmt: { printWidth: 120 } });\n',
    "dist/bin/coding-kit.mjs": "",
    "dist/tsconfig/effect.json": "{}",
    "docs/opengrep.md": "",
    "docs/rules/README.md": "",
    "opengrep/request-input.yaml": "",
    "skills/coding-kit/SKILL.md": "",
    "skills/coding-kit/references/typescript.md": "",
    ...changed,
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
    ["an unmanaged lint block", "{ lint: {}, fmt: { printWidth: 120 } }"],
    ["no fmt block", '{ lint: { settings: { "coding-kit": { managed: true } } } }'],
  ])("refuses a package whose Vite+ config has %s", async (_, config) => {
    const text = `export const defineVitePlusCodingKit = () => (${config});\n`;
    const dir = unpacked(100, undefined, { "dist/vite-plus/index.mjs": text });
    await expect(smokeTarball(dir)).rejects.toThrow("defineVitePlusCodingKit()");
  });

  it.each([
    ["has no checkArchitecture()", { "dist/architecture/index.mjs": "export const check = () => [];\n" }],
    ["has no function under that name", { "dist/architecture/index.mjs": "export const checkArchitecture = [];\n" }],
  ])("refuses a package whose architecture entry %s", async (_, changed) => {
    await expect(smokeTarball(unpacked(100, undefined, changed))).rejects.toThrow("gives no checkArchitecture()");
  });

  it("refuses a package whose architecture entry can't be loaded", async () => {
    const dir = unpacked(100, undefined, { "dist/architecture/index.mjs": 'import "./gone.mjs";\n' });
    await expect(smokeTarball(dir)).rejects.toThrow("gone.mjs");
  });

  it("refuses a package that doesn't export its architecture entry", async () => {
    const { "./architecture": _, ...exports } = ENTRIES;
    const dir = unpacked(100, undefined, { "package.json": JSON.stringify({ exports }) });
    await expect(smokeTarball(dir)).rejects.toThrow("package.json exports no ./architecture");
  });

  it.each([
    "dist/architecture/index.mjs",
    "dist/vite-plus/index.mjs",
    "dist/bin/coding-kit.mjs",
    "dist/tsconfig/effect.json",
    "docs/opengrep.md",
    "docs/rules/README.md",
    "opengrep/request-input.yaml",
    "skills/coding-kit/SKILL.md",
    "skills/coding-kit/references/typescript.md",
  ])("refuses a package without %s", async (file) => {
    await expect(smokeTarball(unpacked(100, file))).rejects.toThrow(`${file} is missing`);
  });
});
