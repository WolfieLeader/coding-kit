import { execFile } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { SuiteLockTimeout, withSuiteLock } from "./suite-lock.ts";

const dir = mkdtempSync(join(tmpdir(), "coding-kit-lock-"));
const said = vi.spyOn(console, "error").mockReturnValue();
afterEach(() => {
  said.mockClear();
});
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
const [lockPath, inside, left, rounds] = process.argv.slice(1);
for (let round = 0; round < Number(rounds); round += 1) {
  await withSuiteLock({ lockPath, pollIntervalMs: 0, timeoutMs: 20_000 }, () => {
    writeFileSync(inside, "", { flag: "wx" });
    rmSync(inside);
    if (left !== "") writeFileSync(lockPath, left);
  });
}
`;

/** Each round makes and removes files, which a developer's computer indexes and watches. CI tries harder. */
const CONTENTION = process.env["CI"] === undefined ? { processes: 4, rounds: 15 } : { processes: 8, rounds: 100 };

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
        Array.from({ length: CONTENTION.processes }, () =>
          run(process.execPath, [
            "--input-type=module",
            "-e",
            WORKER,
            lockPath,
            join(dir, "inside"),
            left,
            String(CONTENTION.rounds),
          ]),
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
    // A full suite can take longer than any limit on its age, and two at once is what the lock is there to stop.
    [
      "that its process has had for hours",
      (path: string) => {
        writeFileSync(path, JSON.stringify({ ...JSON.parse(crashed), pid: process.pid, acquiredAt: new Date(0) }));
        utimesSync(path, 0, 0);
      },
    ],
    [
      "that another user holds",
      (path: string) => {
        writeFileSync(path, JSON.stringify({ ...JSON.parse(crashed), pid: process.pid }));
        chmodSync(path, 0);
        utimesSync(path, 0, 0);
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

  // A push that waits for another worktree's tests looks hung when nothing says so.
  it("says whom it waits for, and gets in when they are done", async () => {
    const lockPath = join(dir, "held.lock");
    const acquiredAt = new Date().toISOString();
    writeFileSync(lockPath, JSON.stringify({ pid: process.pid, token: "a", acquiredAt, name: "x" }));
    const waiting = withSuiteLock({ name: "tests", lockPath, timeoutMs: 10_000, pollIntervalMs: 1 }, () => "in");
    await vi.waitFor(() => {
      expect(said).toHaveBeenCalled();
    });
    rmSync(lockPath);
    expect(await waiting).toBe("in");
    expect(said.mock.calls).toStrictEqual([
      [`waiting for tests lock (held by PID ${String(process.pid)}, since ${acquiredAt})`],
    ]);
  });

  it("says nothing when the lock is free", async () => {
    await withSuiteLock({ lockPath: join(dir, "free.lock") }, () => "in");
    expect(said).not.toHaveBeenCalled();
  });

  it("ends with an error of its own that says who has the lock, and where it is", async () => {
    const lockPath = join(dir, "held.lock");
    await withSuiteLock({ lockPath }, async () => {
      const late = withSuiteLock({ name: "tests", lockPath, timeoutMs: 20, pollIntervalMs: 5 }, () => "in");
      await expect(late).rejects.toBeInstanceOf(SuiteLockTimeout);
      await expect(late).rejects.toThrow(
        new RegExp(String.raw`^Timed out waiting for tests lock \(held by PID ${String(process.pid)}, since \S+Z\): `),
      );
      await expect(late).rejects.toThrow(lockPath);
      // It looked several times, and spoke once.
      expect(said).toHaveBeenCalledOnce();
    });
  });
});
