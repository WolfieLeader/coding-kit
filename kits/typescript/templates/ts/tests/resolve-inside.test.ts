import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { isAppError } from "../errors.ts";
import { resolveInside } from "../resolve-inside.ts";

describe("resolveInside", () => {
  let base = "";
  let root = "";

  beforeEach(async () => {
    base = await realpath(await mkdtemp(join(tmpdir(), "resolve-inside-")));
    root = join(base, "uploads");
    await mkdir(join(root, "a"), { recursive: true });
    await mkdir(join(base, "uploads-evil"));
    await writeFile(join(root, "a", "file.txt"), "ours");
    await writeFile(join(base, "uploads-evil", "file.txt"), "theirs");
    await writeFile(join(base, "secret.txt"), "secret");
  });

  afterEach(async () => {
    await rm(base, { recursive: true, force: true });
  });

  it.each([
    ["a/file.txt", "a/file.txt"],
    ["./a/../a/file.txt", "a/file.txt"],
    ["new.txt", "new.txt"],
    ["new/folder/file.txt", "new/folder/file.txt"],
    ["..hidden", "..hidden"],
    ["a/...", "a/..."],
  ])("gives the path of %s", async (input, path) => {
    await expect(resolveInside(root, input)).resolves.toBe(join(root, path));
  });

  it.each([
    ["a step out", "../secret.txt"],
    ["a step out from inside", "a/../../secret.txt"],
    ["the folder next to it with the same start", "../uploads-evil/file.txt"],
    ["an absolute path", "/etc/passwd"],
    ["a null byte", "a/file.txt\0.png"],
    ["the folder itself", "."],
    ["nothing", ""],
    ["the parent", ".."],
  ])("refuses %s", async (_name, input) => {
    await expect(resolveInside(root, input)).rejects.toThrow("outside");
  });

  it("refuses a link that leads out, and what is behind it", async () => {
    await symlink(base, join(root, "out"));
    await symlink(join(base, "secret.txt"), join(root, "link.txt"));
    await expect(resolveInside(root, "out/secret.txt")).rejects.toThrow("outside");
    await expect(resolveInside(root, "out/new.txt")).rejects.toThrow("outside");
    await expect(resolveInside(root, "link.txt")).rejects.toThrow("outside");
  });

  it("refuses a link to a file that isn't there yet, which a write would make", async () => {
    await symlink(join(base, "new.txt"), join(root, "later.txt"));
    await expect(resolveInside(root, "later.txt")).rejects.toThrow("outside");
  });

  it("follows a link that stays inside", async () => {
    await symlink(join(root, "a"), join(root, "same"));
    await expect(resolveInside(root, "same/file.txt")).resolves.toBe(join(root, "a", "file.txt"));
  });

  it("takes a root that is a link itself", async () => {
    await symlink(root, join(base, "current"));
    await expect(resolveInside(join(base, "current"), "a/file.txt")).resolves.toBe(join(root, "a", "file.txt"));
  });

  it("answers 400, and says nothing about the disk", async () => {
    const error: unknown = await resolveInside(root, "../secret.txt").catch((cause: unknown) => cause);
    expect(isAppError(error) && error.status).toBe(400);
    expect(isAppError(error) && JSON.stringify(error.toPublicPayload())).not.toContain("uploads");
  });

  it("answers 400 for a path that no file can have", async () => {
    await symlink(join(root, "round"), join(root, "round"));
    const inputs = ["round", "round/file.txt", "a/file.txt/more", "x".repeat(300), `a/${"x".repeat(300)}/file.txt`];
    for (const input of inputs) {
      const error: unknown = await resolveInside(root, input).catch((cause: unknown) => cause);
      expect(isAppError(error) && error.status, input.slice(0, 20)).toBe(400);
    }
  });

  it("throws the disk's own error when the root isn't there", async () => {
    await expect(resolveInside(join(base, "missing"), "a.txt")).rejects.toThrow("ENOENT");
  });
});
