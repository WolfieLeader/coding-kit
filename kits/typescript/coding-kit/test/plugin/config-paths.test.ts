import { dirname, join, parse, resolve } from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { configRelativePaths } from "../../src/plugin/ast.ts";

/** The folders on the disk and where each really is, and those that nobody may read. */
const disk = vi.hoisted(() => ({ links: new Map<string, string>(), refused: new Set<string>() }));

vi.mock("node:fs", async (original) => ({
  ...(await original<typeof import("node:fs")>()),
  existsSync: (path: string) => disk.links.has(path) || disk.refused.has(path),
  realpathSync: (path: string) => {
    const real = disk.links.get(path);
    if (real === undefined) throw new Error(`EACCES: permission denied, realpath '${path}'`);
    return real;
  },
}));

const root = parse(resolve("/")).root;
const app = join(root, "app");

describe("the path of a linted file", () => {
  beforeEach(() => {
    disk.links.clear();
    disk.refused.clear();
  });

  it("ends at the root, also when that is a drive that isn't there", () => {
    expect(configRelativePaths({ cwd: app, filename: join(app, "src", "page.ts") })).toEqual(["src/page.ts"]);
  });

  it("goes by the folder around one that nobody may read", () => {
    disk.links.set(root, root);
    disk.links.set(app, join(root, "real"));
    disk.refused.add(join(app, "src"));
    expect(configRelativePaths({ cwd: app, filename: "src/page.ts" })).toEqual(["src/page.ts"]);
  });

  it("is none for the folder itself, and for the one that holds it", () => {
    expect(configRelativePaths({ cwd: app, filename: app })).toEqual([]);
    expect(configRelativePaths({ cwd: app, filename: dirname(app) })).toEqual([]);
    expect(configRelativePaths({ cwd: app, filename: join(app, "..page.ts") })).toEqual(["..page.ts"]);
  });
});
