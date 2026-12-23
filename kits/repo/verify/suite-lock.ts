import { randomUUID } from "node:crypto";
import { linkSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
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

const DEFAULT_LOCK_NAME = "heavy-suite";
const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_POLL_MS = 250;
const DEFAULT_STALE_MS = 30 * 60_000;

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

/** Who has the lock: "nobody" when there is none, and `null` for a file that says nothing. */
function readLockPayload(lockPath: string): LockPayload | "nobody" | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(lockPath, "utf8"));
    if (typeof parsed !== "object" || parsed === null) return null;
    const { pid, token, acquiredAt, name }: { readonly [Name in keyof LockPayload]?: unknown } = parsed;
    return typeof pid === "number" &&
      typeof token === "string" &&
      typeof acquiredAt === "string" &&
      typeof name === "string"
      ? { pid, token, acquiredAt, name }
      : null;
  } catch (error) {
    return codeOf(error) === "ENOENT" ? "nobody" : null;
  }
}

function isStaleLock(lockPath: string, staleAfterMs: number): boolean {
  const payload = readLockPayload(lockPath);
  // Its owner may just have released it: no lock is no old lock.
  if (payload === "nobody") return false;
  if (payload === null || !isProcessAlive(payload.pid)) return true;
  const acquiredMs = Date.parse(payload.acquiredAt);
  return Number.isNaN(acquiredMs) || Date.now() - acquiredMs > staleAfterMs;
}

/** Links a file that is already written, so nobody ever reads half a lock and takes it for an old one. */
function tryCreateLock(lockPath: string, payload: LockPayload): boolean {
  const written = `${lockPath}.${randomUUID()}`;
  writeFileSync(written, `${JSON.stringify(payload)}\n`, { mode: 0o600, flag: "wx" });
  try {
    linkSync(written, lockPath);
    return true;
  } catch (error) {
    if (codeOf(error) === "EEXIST") return false;
    throw error;
  } finally {
    unlinkSync(written);
  }
}

/**
 * Removes an old lock, and says whether this waiter was the one to look. Only one looks at a time, under a lock of its
 * own: a second one that saw the old lock could otherwise remove the new lock of a third.
 */
function removeStaleLock(lockPath: string, staleAfterMs: number, payload: LockPayload): boolean {
  const looking = `${lockPath}.looking`;
  if (!tryCreateLock(looking, payload)) {
    if (isStaleLock(looking, staleAfterMs)) rmSync(looking, { force: true });
    return false;
  }
  try {
    if (isStaleLock(lockPath, staleAfterMs)) rmSync(lockPath, { force: true });
    return true;
  } finally {
    rmSync(looking, { force: true });
  }
}

function releaseIfOwned(lockPath: string, token: string): void {
  const current = readLockPayload(lockPath);
  if (current === null || current === "nobody" || current.token !== token) {
    return;
  }
  try {
    unlinkSync(lockPath);
  } catch {
    // Already removed by another cleanup path.
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Acquires a machine-wide lock file, which `link` creates whole or not at all, and takes over one whose process is gone.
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
        releaseIfOwned(lockPath, token);
      };
      process.on("exit", cleanup);

      return {
        path: lockPath,
        release: cleanup,
      };
    }

    if (isStaleLock(lockPath, staleAfterMs) && removeStaleLock(lockPath, staleAfterMs, payload)) {
      continue;
    }

    if (Date.now() >= deadline) {
      const holder = readLockPayload(lockPath);
      const detail =
        holder !== null && holder !== "nobody"
          ? `held by PID ${String(holder.pid)} since ${holder.acquiredAt}`
          : "held by another process";
      throw new Error(`Timed out waiting for suite lock ${lockPath} (${detail})`);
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
