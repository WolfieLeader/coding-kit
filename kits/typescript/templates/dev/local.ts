import { createHash } from "node:crypto";
import { closeSync, constants, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import path from "node:path";

/**
 * WHATWG Fetch restricted ports that browsers refuse to connect to over HTTP(S).
 * Derived from https://fetch.spec.whatwg.org/#port-blocking (non-privileged subset >= 1024).
 */
export const BROWSER_BLOCKED_PORTS: ReadonlySet<number> = new Set([
  1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080,
]);

export type WorktreePorts = {
  readonly slot: number;
  readonly web: number;
  readonly api: number;
  readonly db: number;
  readonly cache: number;
  readonly otel: number;
};

function portsForSlot(slot: number, basePort: number): WorktreePorts {
  const offset = basePort + slot * 10;
  return {
    slot,
    web: offset,
    api: offset + 1,
    db: offset + 2,
    cache: offset + 3,
    otel: offset + 4,
  };
}

function hasBrowserBlockedPort(ports: WorktreePorts): boolean {
  return [ports.web, ports.api, ports.db, ports.cache, ports.otel].some((port) => BROWSER_BLOCKED_PORTS.has(port));
}

/** Every slot that a browser can use, from this one on and around. */
function* browserSafeSlots(from: number, basePort: number): Generator<WorktreePorts> {
  for (let offset = 0; offset < 800; offset += 1) {
    const candidate = portsForSlot((from + offset) % 800, basePort);
    if (!hasBrowserBlockedPort(candidate)) yield candidate;
  }
}

/**
 * Compute a deterministic candidate port slot for any git worktree path while avoiding
 * WHATWG Fetch browser-blocked ports (such as `6679` or `10080`).
 *
 * Hash slots can collide across distinct paths (800 slots total). For live multi-worktree
 * execution, always use `reserveWorktreePorts()`, which probes loopback TCP availability
 * and acquires an atomic `O_EXCL` lockfile to guarantee collision-free ports.
 */
export function portsOf(worktreePath: string, basePort: number = 10_000): WorktreePorts {
  if (!Number.isInteger(basePort) || basePort < 1024 || basePort + 8_000 > 65_535) {
    throw new RangeError(`basePort must be an integer in [1024, 57535], received ${String(basePort)}`);
  }
  const normalized = path.resolve(worktreePath);
  const digest = createHash("sha256").update(normalized).digest();
  // 800 deterministic slots spaced by 10 ports each (basePort .. basePort + 7999)
  const rawSlot = digest.readUInt16BE(0) % 800;
  const [first] = browserSafeSlots(rawSlot, basePort);
  if (first) return first;
  throw new Error(`Unable to allocate browser-safe ports starting from ${String(basePort)}`);
}

async function isHostPortAvailable(port: number, host: string, ignoreUnsupportedHost = false): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();
    server.unref();
    server.once("error", (err: NodeJS.ErrnoException) => {
      if (ignoreUnsupportedHost && (err.code === "EADDRNOTAVAIL" || err.code === "EAFNOSUPPORT")) {
        resolve(true);
        return;
      }
      resolve(false);
    });
    server.listen(port, host, () => {
      server.close(() => {
        resolve(true);
      });
    });
  });
}

/** One address after the other: on Linux, a probe of `0.0.0.0` fails while the one of `127.0.0.1` listens. */
async function isPortAvailable(port: number): Promise<boolean> {
  return (
    (await isHostPortAvailable(port, "127.0.0.1")) &&
    (await isHostPortAvailable(port, "0.0.0.0")) &&
    (await isHostPortAvailable(port, "::1", true))
  );
}

export type ReservedWorktreePorts = {
  readonly ports: WorktreePorts;
  readonly lockFile: string;
  readonly release: () => void;
};

export type ReservePortsOptions = {
  readonly basePort?: number;
  /** Default: `coding-kit-worktree-slots` in `$XDG_RUNTIME_DIR`, or in `~/.cache` without one. */
  readonly lockDir?: string;
  /** Set `false` in restricted sandboxes that disallow loopback binds. Default: `true`. */
  readonly probeTcp?: boolean;
};

/**
 * A folder that only this user can write. In a shared one such as `/tmp`, anyone can take every slot, or leave a link to
 * a file of this user in place of a lock. In `~/.cache`, the lock of a process that was killed stays until its worktree
 * reserves again, or someone deletes it.
 */
function defaultLockDir(): string {
  const runtimeDir = process.env["XDG_RUNTIME_DIR"];
  const parent = runtimeDir === undefined || runtimeDir === "" ? path.join(homedir(), ".cache") : runtimeDir;
  return path.join(parent, "coding-kit-worktree-slots");
}

function codeOf(err: unknown): unknown {
  return err instanceof Error && "code" in err ? err.code : undefined;
}

const { O_CREAT, O_EXCL, O_NOFOLLOW, O_RDONLY, O_WRONLY } = constants;

/** The worktree in a lockfile: none for a file that is gone, and an empty one for a link, which this never follows. */
function readHolder(lockFile: string): string | undefined {
  let fd: number;
  try {
    // Windows has no `O_NOFOLLOW`, and `| undefined` changes nothing.
    fd = openSync(lockFile, O_RDONLY | O_NOFOLLOW);
  } catch (err) {
    if (codeOf(err) === "ENOENT") return undefined;
    if (codeOf(err) === "ELOOP") return "";
    throw err;
  }
  try {
    return readFileSync(fd, "utf8").trim();
  } finally {
    closeSync(fd);
  }
}

export type InspectedWorktreePorts = WorktreePorts & {
  /** Whether this worktree holds the slot. If not, it is the next one that no other worktree holds. */
  readonly reserved: boolean;
};

/**
 * Read the worktree's reservation, or preview the slot that it would get, without claiming it. It opens no socket, so
 * `reserveWorktreePorts()` can still pass over a previewed slot in which some other program listens.
 */
export function inspectWorktreePorts(
  worktreePath: string,
  options: Pick<ReservePortsOptions, "basePort" | "lockDir"> = {},
): InspectedWorktreePorts {
  const base = options.basePort ?? 10_000;
  const preferred = portsOf(worktreePath, base);
  const dir = options.lockDir ?? defaultLockDir();
  let files: string[] = [];
  try {
    files = readdirSync(dir);
  } catch (error) {
    if (codeOf(error) !== "ENOENT") throw error;
  }
  const held = new Set<number>();
  for (const file of files) {
    const match = /^slot-(\d+)-(\d+)\.lock$/.exec(file);
    const slot = Number(match?.[2]);
    if (Number(match?.[1]) !== base || slot >= 800) continue;
    const holder = readHolder(path.join(dir, file));
    if (holder === path.resolve(worktreePath)) return { ...portsForSlot(slot, base), reserved: true };
    if (holder !== undefined) held.add(slot);
  }
  for (const candidate of browserSafeSlots(preferred.slot, base)) {
    if (!held.has(candidate.slot)) return { ...candidate, reserved: false };
  }
  throw new Error(`Every slot from port ${String(base)} is reserved`);
}

/** Takes a slot: it is `new`, or this worktree's `own` from before, or `held` by another one. */
function takeLock(lockFile: string, worktree: string): "held" | "new" | "own" {
  // Its holder can give it back between the two steps. A slot that keeps changing hands is somebody's.
  for (let tries = 0; tries < 3; tries += 1) {
    let fd: number;
    try {
      fd = openSync(lockFile, O_CREAT | O_EXCL | O_WRONLY | O_NOFOLLOW, 0o600);
    } catch (err) {
      if (codeOf(err) !== "EEXIST") throw err;
      const holder = readHolder(lockFile);
      if (holder === undefined) continue;
      return holder === worktree ? "own" : "held";
    }
    try {
      writeFileSync(fd, `${worktree}\n`, "utf8");
    } catch (err) {
      closeSync(fd);
      // An empty lock has no owner who could give it back.
      rmSync(lockFile, { force: true });
      throw err;
    }
    closeSync(fd);
    return "new";
  }
  return "held";
}

/**
 * Reserve a collision-free slot for `worktreePath` using both an atomic `O_CREAT | O_EXCL`
 * lockfile in `lockDir` and live loopback TCP probes on every port in the slot.
 * If another worktree already claimed the preferred hash slot (or a port is in use), linear
 * probing advances deterministically to the next free browser-safe slot.
 */
export async function reserveWorktreePorts(
  worktreePath: string,
  options: ReservePortsOptions = {},
): Promise<ReservedWorktreePorts> {
  const basePort = options.basePort ?? 10_000;
  const lockDir = options.lockDir ?? defaultLockDir();
  const probeTcp = options.probeTcp ?? true;
  const preferred = portsOf(worktreePath, basePort);
  const normalized = path.resolve(worktreePath);
  mkdirSync(lockDir, { recursive: true, mode: 0o700 });

  for (const candidate of browserSafeSlots(preferred.slot, basePort)) {
    const lockFile = path.join(lockDir, `slot-${String(basePort)}-${String(candidate.slot)}.lock`);
    const lock = takeLock(lockFile, normalized);
    if (lock === "held") continue;

    // The worktree's own servers may listen on the ports of a lock that it has from before.
    if (probeTcp && lock === "new") {
      const checks = await Promise.all([
        isPortAvailable(candidate.web),
        isPortAvailable(candidate.api),
        isPortAvailable(candidate.db),
        isPortAvailable(candidate.cache),
        isPortAvailable(candidate.otel),
      ]);
      if (checks.some((free) => !free)) {
        rmSync(lockFile, { force: true });
        continue;
      }
    }

    // Only the handle that acquired the lock removes it, and only once: after that, it can be another worktree's.
    let isOurs = lock === "new";
    return {
      ports: candidate,
      lockFile,
      release: () => {
        if (isOurs) rmSync(lockFile, { force: true });
        isOurs = false;
      },
    };
  }

  throw new Error(`Unable to reserve free ports for ${normalized}`);
}

/**
 * Produce a Compose-safe deterministic project name (`[a-z0-9_-]`) scoped to a worktree.
 */
export function composeProjectOf(prefix: string, worktreePath: string): string {
  const safePrefix =
    prefix
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "app";
  const hash = createHash("sha256").update(path.resolve(worktreePath)).digest("hex").slice(0, 8);
  return `${safePrefix}-${hash}`;
}

export type WorktreeState = {
  readonly path: string;
  readonly project: string;
  readonly existsOnDisk: boolean;
  readonly mergedIntoMain: boolean;
  readonly current: boolean;
  readonly locked: boolean;
  readonly recent: boolean;
  readonly busy: boolean;
  /**
   * `git -C <path> status --porcelain --untracked-files=normal` prints something. Without the option, a repository with
   * `status.showUntrackedFiles=no` shows no untracked files, and Git removes them unasked. It does so with ignored ones
   * too, such as `.env`: `--ignored` lists those. For a folder that is gone, `true` unless you know it was deleted.
   */
  readonly dirty: boolean;
  /**
   * `git rev-list --count <HEAD> --not --remotes`, after `git fetch --prune`: commits that no remote has. `git worktree
   * list --porcelain` prints the `HEAD`, also of a worktree whose folder is gone.
   */
  readonly unpushedCommits: number;
};

export type GcAction = {
  readonly kind: "compose-down" | "worktree-remove" | "worktree-prune";
  readonly target: string;
  readonly command: readonly string[];
  readonly reason: string;
};

function inUse(state: WorktreeState): boolean {
  return state.current || state.locked || state.recent || state.busy;
}

/** Any count but 0 is work, also `NaN` or a negative one from a caller that failed to read it. */
function holdsWork(state: WorktreeState): boolean {
  return state.dirty || state.unpushedCommits !== 0;
}

/**
 * Plan stale Compose project and merged-worktree cleanup.
 * Returns executable argv arrays without running anything so callers stay dry-run by default
 * and require explicit `--apply` before removing resources.
 *
 * A merged worktree that still holds work stays as it is, with its containers: someone can go on in it after the merge.
 * After a squash merge, the branch's own commits count as unpushed once its remote branch is gone: a person decides.
 *
 * `git worktree prune` forgets every missing worktree, with the commits of a detached `HEAD`, so pass them all: one that
 * may hold work holds it back. `git worktree repair <new path>` finds a folder that moved, and `git worktree lock <path>`
 * keeps one on a drive that isn't mounted.
 *
 * Mark the current checkout (including its subdirectories), locked worktrees, recent checkouts and
 * those with active processes before planning. A fresh branch can already look merged.
 */
export function planWorktreeGc(states: readonly WorktreeState[]): readonly GcAction[] {
  const actions: GcAction[] = [];

  for (const state of states) {
    if (inUse(state)) continue;
    if (!state.existsOnDisk) {
      actions.push({
        kind: "compose-down",
        target: state.project,
        command: ["docker", "compose", "-p", state.project, "down", "--remove-orphans"],
        reason: "worktree path no longer exists on disk",
      });
      continue;
    }

    if (state.mergedIntoMain && !holdsWork(state)) {
      actions.push(
        {
          kind: "compose-down",
          target: state.project,
          command: ["docker", "compose", "-p", state.project, "down", "--remove-orphans"],
          reason: "worktree branch is already merged into main",
        },
        {
          kind: "worktree-remove",
          target: state.path,
          command: ["git", "worktree", "remove", state.path],
          reason: "worktree branch is already merged into main",
        },
      );
    }
  }

  const missing = states.filter((state) => !state.existsOnDisk);
  if (missing.length > 0 && !missing.some((state) => inUse(state) || holdsWork(state))) {
    actions.push({
      kind: "worktree-prune",
      target: "git-worktrees",
      command: ["git", "worktree", "prune"],
      reason: "one or more worktree paths no longer exist on disk",
    });
  }

  return actions;
}

export type RecordedPid = {
  readonly pid: number;
  readonly expectedCommandFragment: string;
};

/**
 * Verify a PID's live command line still matches what we originally started before
 * sending a signal — avoiding accidental termination of a reused PID.
 */
export function isOwnedProcess(recorded: RecordedPid, liveCommandLine: string | undefined): boolean {
  if (!Number.isInteger(recorded.pid) || recorded.pid <= 1) {
    return false;
  }
  if (recorded.expectedCommandFragment.trim().length === 0) {
    return false;
  }
  if (liveCommandLine === undefined || liveCommandLine.trim().length === 0) {
    return false;
  }
  return liveCommandLine.includes(recorded.expectedCommandFragment);
}

/** Run a local worker's schedules on demand. No timer or background server is started. */
export async function triggerScheduled(
  port: number,
  crons: readonly string[],
  send: (url: URL) => Promise<Response> = (url) =>
    fetch(url, { signal: AbortSignal.timeout(10_000), redirect: "error" }),
): Promise<void> {
  for (const cron of crons) {
    const url = new URL(`http://127.0.0.1:${String(port)}/cdn-cgi/local/scheduled`);
    url.searchParams.set("cron", cron);
    const response = await send(url);
    await response.body?.cancel();
    if (!response.ok) throw new Error(`Local cron ${cron} failed with HTTP ${String(response.status)}`);
  }
}

if (import.meta.main && process.argv[2] === "ports") {
  console.log(JSON.stringify(inspectWorktreePorts(process.cwd())));
}
