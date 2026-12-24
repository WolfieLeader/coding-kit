import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { isOlderThan } from "../../src/plugin/versions.ts";

/** Holds every project, so that one removal takes them all. */
const projects = mkdtempSync(join(tmpdir(), "coding-kit-versions-"));
afterAll(() => {
  rmSync(projects, { recursive: true, force: true });
});

/** A project with these files; the path of one source file in `packages/api`. */
function project(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(projects, "project-"));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return join(root, "packages/api/src/index.ts");
}

const asks = (zod: string): string => JSON.stringify({ dependencies: { zod } });

describe("isOlderThan", () => {
  it.each([
    ["what is installed", { "node_modules/zod/package.json": '{"version":"4.3.6"}', "package.json": asks("^4.6.0") }],
    ["what the package asks for", { "packages/api/package.json": asks("^3.25.0"), "package.json": asks("4.6.0") }],
    ["npm's catalog", { "package.json": '{"workspaces":{"catalog":{"zod":"4.5.9"}}}' }],
    [
      "pnpm's catalog",
      {
        "packages/api/package.json": asks("catalog:"),
        "pnpm-workspace.yaml": 'packages:\n  - packages/*\ncatalog:\n  "@hono/zod": ^1.0.0\n  zod: "4.5.0" # soon\n',
      },
    ],
  ])("reads %s", (_, files) => {
    expect(isOlderThan(project(files), "zod", [4, 6])).toBe(true);
  });

  it.each([
    ["the same version", { "package.json": asks("~4.6.0") }],
    ["a newer one", { "package.json": asks("5") }],
    ["one that nobody names", { "package.json": "{}" }],
    ["a broken file", { "package.json": "{" }],
  ])("takes %s for current", (_, files) => {
    expect(isOlderThan(project(files), "zod", [4, 6])).toBe(false);
  });
});
