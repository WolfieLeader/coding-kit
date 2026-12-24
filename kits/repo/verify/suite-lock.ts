import { randomUUID } from "node:crypto";
import { readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type SuiteLockOptions = {
  readonly name?: string;
  readonly lockPath?: string;
  readonly timeoutMs?: number;
  readonly pollIntervalMs?: number;
  readonly staleAfterMs?: number;
};

type LockPayload = {
  readonly pid: number;
  readonly token: string;
  readonly acquiredAt: string;
  readonly name: string;
};

export type SuiteLockHandle = {
  readonly path: string;
  readonly release: () => void;
};

/** The lock never came free. A caller prints the message, which says it all, and not the stack. */
export class SuiteLockTimeout extends Error {
  override readonly name = "SuiteLockTimeout";
}

const DEFAULT_LOCK_NAME = "heavy-suite";
const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_POLL_MS = 250;
const DEFAULT_STALE_MS = 30 * 60_000;
/** Longer than a process needs to write its lock file. */
const WRITING_MS = 10_000;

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

/** Who has the lock: "nobody" when there is none, "another user" when only they can read it, `null` when it says nothing. */
type Holder = LockPayload | "nobody" | "another user" | null;

function readLockPayload(lockPath: string): Holder {
  try {
    const parsed: unknown = JSON.parse(readFileSync(lockPath, "utf8"));
    if (typeof parsed !== "object" || parsed === null) return null;
    const { pid, token, acquiredAt, name }: { readonly [Name in keyof LockPayload]?: unknown } = parsed;
    return typeof pid === "number" &&
      typeof token === "string" &&
      /^[\w-]+$/.test(token) &&
      typeof acquiredAt === "string" &&
      typeof name === "string"
      ? { pid, token, acquiredAt, name }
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

function isStaleLock(lockPath: string, holder: Holder, staleAfterMs: number): boolean {
  // Its owner may just have released it: no lock is no old lock.
  if (holder === "nobody") return false;
  if (holder === null || holder === "another user") {
    const age = Date.now() - (statSync(lockPath, { throwIfNoEntry: false })?.mtimeMs ?? Infinity);
    // When it says nothing, its owner is still writing it.
    return age > (holder === null ? WRITING_MS : staleAfterMs);
  }
  if (!isProcessAlive(holder.pid)) return true;
  const acquiredMs = Date.parse(holder.acquiredAt);
  return Number.isNaN(acquiredMs) || Date.now() - acquiredMs > staleAfterMs;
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
function removeStaleLock(lockPath: string, staleAfterMs: number, payload: LockPayload): boolean {
  const holder = readLockPayload(lockPath);
  if (!isStaleLock(lockPath, holder, staleAfterMs)) return false;
  const claim = `${lockPath}.${tokenOf(holder)}`;
  if (!tryCreateLock(claim, payload)) {
    removeStaleLock(claim, staleAfterMs, payload);
    return false;
  }
  try {
    const now = readLockPayload(lockPath);
    return tokenOf(now) === tokenOf(holder) && isStaleLock(lockPath, now, staleAfterMs) && tryRemove(lockPath);
  } finally {
    tryRemove(claim);
  }
}

function releaseIfOwned(lockPath: string, payload: LockPayload): void {
  if (tokenOf(readLockPayload(lockPath)) === tokenOf(payload)) tryRemove(lockPath);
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
  const lockPath = options.lockPath ?? join(tmpdir(), `suite-lock-${safeName}.lock`);
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_MS;
  const staleAfterMs = options.staleAfterMs ?? DEFAULT_STALE_MS;

  const token = randomUUID();
  const deadline = Date.now() + timeoutMs;
  let told = false;

  for (;;) {
    const payload: LockPayload = {
      pid: process.pid,
      token,
      acquiredAt: new Date().toISOString(),
      name,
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
        release: cleanup,
      };
    }

    if (removeStaleLock(lockPath, staleAfterMs, payload)) {
      continue;
    }

    const holder = readLockPayload(lockPath);
    if (Date.now() >= deadline) {
      throw new SuiteLockTimeout(
        `Timed out waiting for ${name} lock (${describeHolder(holder)}): run this again when that process has ended. The lock is ${lockPath}`,
      );
    }
    if (!told && holder !== "nobody") {
      told = true;
      console.error(`waiting for ${name} lock (${describeHolder(holder)})`);
    }

    await sleep(pollIntervalMs);
  }
}

/**
 * Runs an async task while holding the atomic suite lock, always releasing on exit or error.
 */
export async function withSuiteLock<T>(options: SuiteLockOptions, fn: () => Promise<T> | T): Promise<T> {
  const handle = await acquireSuiteLock(options);
  try {
    return await fn();
  } finally {
    handle.release();
  }
}
