import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type SuiteLockOptions = {
  readonly name?: string;
  /** Where the lock file goes: `SUITE_LOCK_DIR`, or the temp folder that every repository on this computer shares. */
  readonly lockDir?: string;
  /** The lock file itself, in place of a name in a folder. */
  readonly lockPath?: string;
  readonly timeoutMs?: number;
  readonly pollIntervalMs?: number;
};

type LockPayload = {
  readonly pid: number;
  readonly token: string;
  readonly acquiredAt: string;
  readonly name: string;
  /** When the process began, in ms. The system gives the number of a process that ended to a new one. */
  readonly processStart?: number | undefined;
};

export type SuiteLockHandle = {
  readonly path: string;
  /** Pass this to what runs under the lock: a run nested in it then waits half as long as this one did. */
  readonly env: { readonly SUITE_LOCK_WAIT_MS: string };
  readonly release: () => void;
};

/** The lock never came free. A caller prints the message, which says it all, and not the stack. */
export class SuiteLockTimeout extends Error {
  override readonly name = "SuiteLockTimeout";
}

const DEFAULT_LOCK_NAME = "heavy-suite";
const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_POLL_MS = 250;
/** Longer than a process needs to write its lock file. */
const WRITING_MS = 10_000;
/** `ps` rounds to a second, and a clock can be set right by a little. */
const START_SLACK_MS = 2000;

function codeOf(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : undefined;
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM means the process exists under another user; ESRCH means it is gone.
    return codeOf(error) === "EPERM";
  }
}

/** Nothing when `ps` can't say, as on Windows, in BusyBox and in a sandbox. */
function processStartTime(pid: number): number | undefined {
  // `ps` prints local time in the user's language, and the other process can have its own settings.
  const env = { ...process.env, LC_ALL: "C", TZ: "UTC" };
  const { stdout } = spawnSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", env });
  const start = Date.parse(`${stdout} UTC`);
  return Number.isNaN(start) ? undefined : start;
}

/** Whether the process that made the lock is there. A new process that got its number is not that one. */
function isHolderAlive({ pid, processStart }: LockPayload): boolean {
  if (!isProcessAlive(pid)) return false;
  const start = processStart === undefined ? undefined : processStartTime(pid);
  return processStart === undefined || start === undefined || Math.abs(start - processStart) <= START_SLACK_MS;
}

/** Who has the lock: "nobody" when there is none, "another user" when only they can read it, `null` when it says nothing. */
type Holder = LockPayload | "nobody" | "another user" | null;

function readLockPayload(lockPath: string): Holder {
  try {
    const parsed: unknown = JSON.parse(readFileSync(lockPath, "utf8"));
    if (typeof parsed !== "object" || parsed === null) return null;
    const { pid, token, acquiredAt, name, processStart }: { readonly [Name in keyof LockPayload]?: unknown } = parsed;
    return typeof pid === "number" &&
      typeof token === "string" &&
      /^[\w-]+$/.test(token) &&
      typeof acquiredAt === "string" &&
      typeof name === "string"
      ? { pid, token, acquiredAt, name, processStart: typeof processStart === "number" ? processStart : undefined }
      : null;
  } catch (error) {
    if (codeOf(error) === "ENOENT") return "nobody";
    return codeOf(error) === "EACCES" ? "another user" : null;
  }
}

function describeHolder(holder: Holder): string {
  return typeof holder === "object" && holder !== null
    ? `held by PID ${String(holder.pid)}, since ${holder.acquiredAt}`
    : `held by ${holder ?? "another process"}`;
}

function tokenOf(holder: Holder): string {
  return typeof holder === "object" && holder !== null ? holder.token : "none";
}

/** A lock is old when its process is gone. Its age proves nothing: a slow suite still runs under it. */
function isStaleLock(lockPath: string, holder: Holder): boolean {
  // Its owner may just have released it: no lock is no old lock. Another user's doesn't say which process has it.
  if (holder === "nobody" || holder === "another user") return false;
  if (holder !== null) return !isHolderAlive(holder);
  // When it says nothing, its owner is still writing it, or ended before that.
  return Date.now() - (statSync(lockPath, { throwIfNoEntry: false })?.mtimeMs ?? Infinity) > WRITING_MS;
}

function tryCreateLock(lockPath: string, payload: LockPayload): boolean {
  try {
    writeFileSync(lockPath, `${JSON.stringify(payload)}\n`, { flag: "wx", mode: 0o600 });
    // Another process may have taken the file for an old one, when this one was stopped before it wrote.
    return tokenOf(readLockPayload(lockPath)) === tokenOf(payload);
  } catch (error) {
    if (codeOf(error) === "EEXIST") return false;
    throw error;
  }
}

/** Fails for a lock that is gone already, and for one that another user made. */
function tryRemove(lockPath: string): boolean {
  try {
    unlinkSync(lockPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Removes an old lock, and says whether it did. Only the process that creates the file named after the lock's token may:
 * a second one that saw the old lock could otherwise remove the new lock of a third. When that process crashes here, its
 * file is an old lock too.
 */
function removeStaleLock(lockPath: string, payload: LockPayload): boolean {
  const holder = readLockPayload(lockPath);
  if (!isStaleLock(lockPath, holder)) return false;
  const claim = `${lockPath}.${tokenOf(holder)}`;
  if (!tryCreateLock(claim, payload)) {
    removeStaleLock(claim, payload);
    return false;
  }
  try {
    const now = readLockPayload(lockPath);
    return tokenOf(now) === tokenOf(holder) && isStaleLock(lockPath, now) && tryRemove(lockPath);
  } finally {
    tryRemove(claim);
  }
}

function releaseIfOwned(lockPath: string, payload: LockPayload): void {
  if (tokenOf(readLockPayload(lockPath)) === tokenOf(payload)) tryRemove(lockPath);
}

/**
 * How long to wait. A run inside another one waits half as long: when the outer run has the lock, the inner one never
 * gets it, and has to say so while the outer one is still there to print it.
 */
function waitMs(timeoutMs: number): number {
  const outer = Number(process.env["SUITE_LOCK_WAIT_MS"]);
  return outer > 0 ? Math.min(timeoutMs, outer / 2) : timeoutMs;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Acquires a machine-wide lock file, which only one process can create, and takes over one whose process is gone.
 * While another process has it, says so once on stderr. Throws a {@link SuiteLockTimeout} when the time is up.
 */
export async function acquireSuiteLock(options: SuiteLockOptions = {}): Promise<SuiteLockHandle> {
  const name = options.name ?? DEFAULT_LOCK_NAME;
  const safeName = name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const lockDir = options.lockDir ?? (process.env["SUITE_LOCK_DIR"] || tmpdir());
  const lockPath = options.lockPath ?? join(lockDir, `suite-lock-${safeName}.lock`);
  const timeoutMs = waitMs(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_MS;

  const token = randomUUID();
  const processStart = processStartTime(process.pid);
  const deadline = Date.now() + timeoutMs;
  let told = false;

  for (;;) {
    const payload: LockPayload = {
      pid: process.pid,
      token,
      acquiredAt: new Date().toISOString(),
      name,
      processStart,
    };

    if (tryCreateLock(lockPath, payload)) {
      let released = false;
      const cleanup = (): void => {
        if (released) {
          return;
        }
        released = true;
        process.off("exit", cleanup);
        releaseIfOwned(lockPath, payload);
      };
      process.on("exit", cleanup);

      return {
        path: lockPath,
        env: { SUITE_LOCK_WAIT_MS: String(timeoutMs) },
        release: cleanup,
      };
    }

    if (removeStaleLock(lockPath, payload)) {
      continue;
    }

    const holder = readLockPayload(lockPath);
    if (!told && holder !== "nobody") {
      told = true;
      console.error(`waiting for ${name} lock (${describeHolder(holder)})`);
    }
    if (Date.now() >= deadline) {
      throw new SuiteLockTimeout(
        `Timed out waiting for ${name} lock (${describeHolder(holder)}): run this again when that process has ended. If it runs no suite, delete ${lockPath}`,
      );
    }

    await sleep(pollIntervalMs);
  }
}

/**
 * Runs an async task while holding the atomic suite lock, always releasing on exit or error.
 */
export async function withSuiteLock<T>(
  options: SuiteLockOptions,
  fn: (lock: SuiteLockHandle) => Promise<T> | T,
): Promise<T> {
  const handle = await acquireSuiteLock(options);
  try {
    return await fn(handle);
  } finally {
    handle.release();
  }
}
