import { execFile } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { afterAll, describe, expect, it, vi } from "vitest";

import { withSuiteLock } from "./suite-lock.ts";

const dir = mkdtempSync(join(tmpdir(), "coding-kit-lock-"));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Runs once, right after the lock file at this path is written. */
const written = vi.hoisted(() => new Map<unknown, () => void>());
vi.mock(import("node:fs"), async (importOriginal) => {
  const fs = await importOriginal();
  const writeAndTell: typeof fs.writeFileSync = (path, ...rest) => {
    fs.writeFileSync(path, ...rest);
    const tell = written.get(path);
    written.delete(path);
    tell?.();
  };
  return { ...fs, writeFileSync: writeAndTell };
});

const crashed = JSON.stringify({
  pid: 999_999_999,
  token: "a",
  acquiredAt: new Date().toISOString(),
  name: "x",
});

/** Takes the lock again and again, and fails when somebody else is inside. Then it releases it, or leaves it as a crash does. */
const WORKER = `
import { rmSync, writeFileSync } from "node:fs";
import { withSuiteLock } from ${JSON.stringify(join(import.meta.dirname, "suite-lock.ts"))};
const [lockPath, inside, left] = process.argv.slice(1);
for (let round = 0; round < 100; round += 1) {
  await withSuiteLock({ lockPath, pollIntervalMs: 0, timeoutMs: 20_000 }, () => {
    writeFileSync(inside, "", { flag: "wx" });
    rmSync(inside);
    if (left !== "") writeFileSync(lockPath, left);
  });
}
`;

describe("withSuiteLock", () => {
  it.each([
    ["releases it", ""],
    ["crashes", crashed],
  ])(
    "lets one process in at a time when each %s",
    async (_, left) => {
      const lockPath = join(dir, "many.lock");
      const run = promisify(execFile);
      await Promise.all(
        Array.from({ length: 8 }, () =>
          run(process.execPath, ["--input-type=module", "-e", WORKER, lockPath, join(dir, "inside"), left]),
        ),
      );
      rmSync(lockPath, { force: true });
      expect(readdirSync(dir)).toStrictEqual([]);
    },
    60_000,
  );

  it.each([
    ["whose process is gone", ".lock", crashed],
    ["that holds no JSON", ".lock", ""],
    ["whose process is gone, after a waiter crashed too", ".lock.a", crashed],
  ])("takes over a lock %s", async (_, file, text) => {
    const lockPath = join(dir, ".lock");
    writeFileSync(lockPath, crashed);
    writeFileSync(join(dir, file), text);
    utimesSync(join(dir, file), 0, 0);
    expect(await withSuiteLock({ lockPath, timeoutMs: 1000, pollIntervalMs: 5 }, () => "in")).toBe("in");
    expect(readdirSync(dir)).toStrictEqual([]);
  });

  it.each([
    ["that its process is still writing", (path: string) => writeFileSync(path, "")],
    [
      "that another user holds",
      (path: string) => {
        writeFileSync(path, JSON.stringify({ ...JSON.parse(crashed), pid: process.pid }));
        chmodSync(path, 0);
        const minuteAgo = Date.now() / 1000 - 60;
        utimesSync(path, minuteAgo, minuteAgo);
      },
    ],
    [
      "that it can't remove",
      (path: string) => {
        mkdirSync(path);
        utimesSync(path, 0, 0);
      },
    ],
  ])("waits for a lock %s", async (_, make) => {
    const lockPath = join(dir, "kept.lock");
    make(lockPath);
    await expect(withSuiteLock({ lockPath, timeoutMs: 20, pollIntervalMs: 5 }, () => "in")).rejects.toThrow(
      "Timed out waiting",
    );
    expect(readdirSync(dir)).toStrictEqual(["kept.lock"]);
    rmSync(lockPath, { recursive: true });
  });

  // A process can be stopped between making the file and writing to it, and then the file looks old.
  it("waits for a lock that another process took over while it was written", async () => {
    const lockPath = join(dir, "taken.lock");
    const other = JSON.stringify({ ...JSON.parse(crashed), pid: process.pid });
    written.set(lockPath, () => writeFileSync(lockPath, other));
    await expect(withSuiteLock({ lockPath, timeoutMs: 20, pollIntervalMs: 5 }, () => "in")).rejects.toThrow(
      `held by PID ${String(process.pid)}`,
    );
    rmSync(lockPath);
  });

  it("waits for a lock whose process runs, and says who has it", async () => {
    const lockPath = join(dir, "held.lock");
    await withSuiteLock({ lockPath }, async () => {
      await expect(withSuiteLock({ lockPath, timeoutMs: 20, pollIntervalMs: 5 }, () => "in")).rejects.toThrow(
        `held by PID ${String(process.pid)}`,
      );
    });
  });
});
