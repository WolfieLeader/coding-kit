import { execFile } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SuiteLockTimeout, withSuiteLock } from "./suite-lock.ts";

const dir = mkdtempSync(join(tmpdir(), "coding-kit-lock-"));
const said = vi.spyOn(console, "error").mockReturnValue();
// These tests may run inside a suite that holds the real lock, and that gives them its settings.
beforeEach(() => {
  vi.stubEnv("SUITE_LOCK_DIR", undefined);
  vi.stubEnv("SUITE_LOCK_WAIT_MS", undefined);
});
const realPlatform = Object.getOwnPropertyDescriptor(process, "platform") ?? {};
afterEach(() => {
  Object.defineProperty(process, "platform", realPlatform);
  procFiles.clear();
  said.mockClear();
  vi.unstubAllEnvs();
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Runs once, right after the lock file at this path is written. */
const written = vi.hoisted(() => new Map<unknown, () => void>());
/** What a file in `/proc` holds, on a computer that has none. */
const procFiles = vi.hoisted(() => new Map<unknown, string>());
vi.mock(import("node:fs"), async (importOriginal) => {
  const fs = await importOriginal();
  const writeAndTell: typeof fs.writeFileSync = (path, ...rest) => {
    fs.writeFileSync(path, ...rest);
    const tell = written.get(path);
    written.delete(path);
    tell?.();
  };
  const readOrFake = new Proxy(fs.readFileSync, {
    apply: (read, self, args): unknown => procFiles.get(args[0]) ?? Reflect.apply(read, self, args),
  });
  return { ...fs, readFileSync: readOrFake, writeFileSync: writeAndTell };
});

const STAT_PATH = `/proc/${String(process.pid)}/stat`;

/** `/proc/<pid>/stat`, in which the start is field 22: https://man7.org/linux/man-pages/man5/proc_pid_stat.5.html */
function statOf(program: string, startTicks: number): string {
  return `7 (${program}) S 1 7 7 0 -1 4194560 10 11 12 13 14 15 16 17 20 0 21 0 ${String(startTicks)} 23 24 25\n`;
}

/** Makes this process one on Linux, with this text in its `/proc/<pid>/stat`. */
function onLinux(stat: string): void {
  vi.spyOn(process, "platform", "get").mockReturnValue("linux");
  procFiles.set(STAT_PATH, stat);
}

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
    // The process of a crashed run is gone, and a new one got its number.
    [
      "whose process number was given to another process",
      ".lock",
      JSON.stringify({
        ...JSON.parse(crashed),
        pid: process.pid,
        processStart: process.platform === "linux" ? "linux-ticks:0" : 0,
      }),
    ],
    ["whose process is gone, after a waiter crashed too", ".lock.a", crashed],
  ])("takes over a lock %s", async (_, file, text) => {
    // `ps` writes a date in the language that it is given, and JavaScript reads only the English one.
    vi.stubEnv("LC_ALL", "fr_FR.UTF-8");
    const lockPath = join(dir, ".lock");
    writeFileSync(lockPath, crashed);
    writeFileSync(join(dir, file), text);
    utimesSync(join(dir, file), 0, 0);
    expect(await withSuiteLock({ lockPath, timeoutMs: 1000, pollIntervalMs: 5 }, () => "in")).toBe("in");
    expect(readdirSync(dir)).toStrictEqual([]);
  });

  it("removes what waiters left when they crashed, and nothing else", async () => {
    const lockPath = join(dir, "swept.lock");
    const alive = JSON.stringify({ ...JSON.parse(crashed), pid: process.pid });
    writeFileSync(`${lockPath}.gone`, crashed);
    writeFileSync(`${lockPath}.here`, alive);
    writeFileSync(join(dir, "other.lock"), crashed);
    await withSuiteLock({ lockPath }, () => {
      expect(readdirSync(dir)).toStrictEqual(["other.lock", "swept.lock", "swept.lock.here"]);
    });
    for (const file of readdirSync(dir)) rmSync(join(dir, file));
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

  // Windows has no `ps`, and a sandbox can refuse it.
  it("waits for a lock whose process still runs, when nothing can say when that one began", async () => {
    const lockPath = join(dir, "kept.lock");
    writeFileSync(lockPath, JSON.stringify({ ...JSON.parse(crashed), pid: process.pid, processStart: 0 }));
    vi.stubEnv("PATH", dir);
    await expect(withSuiteLock({ lockPath, timeoutMs: 20, pollIntervalMs: 5 }, () => "in")).rejects.toThrow(
      "Timed out waiting",
    );
    rmSync(lockPath);
  });

  it.each(["node", "my node", "(foo (bar) baz)", "a) S 1 2 3"])(
    "keeps the start that Linux gives for a program with the name %j",
    async (program) => {
      onLinux(statOf(program, 4242));
      const lockPath = join(dir, "linux.lock");
      await withSuiteLock({ lockPath }, () => {
        expect(JSON.parse(readFileSync(lockPath, "utf8"))).toHaveProperty("processStart", "linux-ticks:4242");
      });
    },
  );

  it("takes over a lock on Linux whose process number was given to another process", async () => {
    onLinux(statOf("node", 4242));
    const lockPath = join(dir, "reused.lock");
    writeFileSync(
      lockPath,
      JSON.stringify({ ...JSON.parse(crashed), pid: process.pid, processStart: "linux-ticks:4241" }),
    );
    expect(await withSuiteLock({ lockPath, timeoutMs: 20, pollIntervalMs: 5 }, () => "in")).toBe("in");
  });

  // `ps` on Linux counts from the clock, so the start of a process moves when the clock is set.
  it("waits for a lock on Linux whose process still runs, after the clock was set", async () => {
    onLinux(statOf("node", 4242));
    const bin = join(dir, "bin");
    mkdirSync(bin);
    const hourLater = `#!/bin/sh\necho >> "$0.calls"\nprintf 'Fri Dec 25 %02d:00:00 2026\\n' $(wc -l < "$0.calls")\n`;
    writeFileSync(join(bin, "ps"), hourLater, { mode: 0o755 });
    vi.stubEnv("PATH", `${bin}:${process.env["PATH"] ?? ""}`);
    const lockPath = join(dir, "clock.lock");
    await withSuiteLock({ lockPath }, async () => {
      const late = withSuiteLock({ lockPath, timeoutMs: 20, pollIntervalMs: 5 }, () => "in");
      await expect(late).rejects.toBeInstanceOf(SuiteLockTimeout);
    });
    rmSync(bin, { recursive: true });
  });

  it.each([
    ["when /proc doesn't say when that one began", "", "linux-ticks:4242"],
    ["when an older version wrote it", statOf("node", 4242), 0],
  ])("waits for a lock on Linux whose process still runs, %s", async (_, stat, processStart) => {
    onLinux(stat);
    const lockPath = join(dir, "unsure.lock");
    writeFileSync(lockPath, JSON.stringify({ ...JSON.parse(crashed), pid: process.pid, processStart }));
    const late = withSuiteLock({ lockPath, timeoutMs: 20, pollIntervalMs: 5 }, () => "in");
    await expect(late).rejects.toBeInstanceOf(SuiteLockTimeout);
    rmSync(lockPath);
  });

  it("waits for a lock whose owner has another language and time zone", async () => {
    const lockPath = join(dir, "abroad.lock");
    await withSuiteLock({ lockPath }, async () => {
      expect(JSON.parse(readFileSync(lockPath, "utf8"))).toHaveProperty("processStart");
      const source = `
        const { withSuiteLock } = await import(${JSON.stringify(join(import.meta.dirname, "suite-lock.ts"))});
        const inside = withSuiteLock({ lockPath: process.argv[1], timeoutMs: 20, pollIntervalMs: 5 }, () => "in");
        console.log(await inside.catch((error) => error.name));`;
      const env = { ...process.env, TZ: "Asia/Tokyo", LC_ALL: "ja_JP.UTF-8" };
      const abroad = await promisify(execFile)(process.execPath, ["--input-type=module", "-e", source, lockPath], {
        env,
      });
      expect(abroad.stdout.trim()).toBe("SuiteLockTimeout");
    });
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

  // On Linux all users have one temp folder, and none can remove the lock that another left there.
  it("keeps the lock in the folder that it is given, and otherwise in SUITE_LOCK_DIR", async () => {
    const [fromOption, fromEnv] = [join(dir, "option"), join(dir, "env")];
    for (const folder of [fromOption, fromEnv]) mkdirSync(folder);
    vi.stubEnv("SUITE_LOCK_DIR", fromEnv);
    const uid = process.getuid === undefined ? "" : `-${String(process.getuid())}`;
    const pathOf = ({ path }: { readonly path: string }): string => path;
    expect(await withSuiteLock({ name: "a" }, pathOf)).toBe(join(fromEnv, `suite-lock-a${uid}.lock`));
    expect(await withSuiteLock({ name: "a", lockDir: fromOption }, pathOf)).toBe(
      join(fromOption, `suite-lock-a${uid}.lock`),
    );
    vi.stubEnv("SUITE_LOCK_DIR", "");
    const name = `coding-kit-test-${String(process.pid)}`;
    expect(await withSuiteLock({ name }, pathOf)).toBe(join(tmpdir(), `suite-lock-${name}${uid}.lock`));
    for (const folder of [fromOption, fromEnv]) rmSync(folder, { recursive: true });
  });

  // A run inside a run that has the lock can never get it. It must say so while the outer one still listens.
  it("waits half as long inside another run, and tells the runs inside it", async () => {
    const lockPath = join(dir, "nested.lock");
    const waitOf = ({ env }: { readonly env: unknown }): unknown => env;
    expect(await withSuiteLock({ lockPath, timeoutMs: 600 }, waitOf)).toStrictEqual({ SUITE_LOCK_WAIT_MS: "600" });
    vi.stubEnv("SUITE_LOCK_WAIT_MS", "600");
    expect(await withSuiteLock({ lockPath, timeoutMs: 600 }, waitOf)).toStrictEqual({ SUITE_LOCK_WAIT_MS: "300" });
    // One that waits less by itself still does.
    expect(await withSuiteLock({ lockPath, timeoutMs: 20 }, waitOf)).toStrictEqual({ SUITE_LOCK_WAIT_MS: "20" });
    vi.stubEnv("SUITE_LOCK_WAIT_MS", "soon");
    expect(await withSuiteLock({ lockPath, timeoutMs: 600 }, waitOf)).toStrictEqual({ SUITE_LOCK_WAIT_MS: "600" });

    vi.stubEnv("SUITE_LOCK_WAIT_MS", "40");
    await withSuiteLock({ lockPath }, async () => {
      const started = performance.now();
      const inner = withSuiteLock({ lockPath, timeoutMs: 60_000, pollIntervalMs: 5 }, () => "in");
      await expect(inner).rejects.toBeInstanceOf(SuiteLockTimeout);
      expect(performance.now() - started).toBeLessThan(5000);
    });
  });

  it("says nothing when the lock is free", async () => {
    await withSuiteLock({ lockPath: join(dir, "free.lock") }, () => "in");
    expect(said).not.toHaveBeenCalled();
  });

  // A slow computer can use up the wait in one look.
  it("says who has the lock when the time is up at the first look", async () => {
    const lockPath = join(dir, "brief.lock");
    await withSuiteLock({ lockPath }, async () => {
      await expect(withSuiteLock({ lockPath, timeoutMs: 0 }, () => "in")).rejects.toBeInstanceOf(SuiteLockTimeout);
      expect(said).toHaveBeenCalledOnce();
    });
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
