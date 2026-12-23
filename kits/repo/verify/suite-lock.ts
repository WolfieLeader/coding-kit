import { randomUUID } from "node:crypto";
import { closeSync, constants, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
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

function readLockPayload(lockPath: string): LockPayload | null {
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
  } catch {
    return null;
  }
}

function isStaleLock(lockPath: string, staleAfterMs: number): boolean {
  const payload = readLockPayload(lockPath);
  if (payload === null) {
    return true;
  }
  if (!isProcessAlive(payload.pid)) {
    return true;
  }
  const acquiredMs = Date.parse(payload.acquiredAt);
  if (Number.isNaN(acquiredMs)) {
    return true;
  }
  return Date.now() - acquiredMs > staleAfterMs;
}

function tryCreateLock(lockPath: string, payload: LockPayload): boolean {
  let fd: number | undefined;
  try {
    fd = openSync(lockPath, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600);
    writeFileSync(fd, `${JSON.stringify(payload)}\n`, "utf8");
    return true;
  } catch (error) {
    if (codeOf(error) === "EEXIST") {
      return false;
    }
    throw error;
  } finally {
    if (fd !== undefined) {
      closeSync(fd);
    }
  }
}

function releaseIfOwned(lockPath: string, token: string): void {
  const current = readLockPayload(lockPath);
  if (current === null || current.token !== token) {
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
 * Acquires an atomic machine-wide lockfile (`O_CREAT | O_EXCL`) with PID staleness recovery.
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

    if (isStaleLock(lockPath, staleAfterMs)) {
      try {
        unlinkSync(lockPath);
        continue;
      } catch {
        // Another waiter may have reclaimed it first; retry.
      }
    }

    if (Date.now() >= deadline) {
      const holder = readLockPayload(lockPath);
      const detail =
        holder !== null ? `held by PID ${String(holder.pid)} since ${holder.acquiredAt}` : "held by another process";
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
