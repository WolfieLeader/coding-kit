import { createHash } from "node:crypto";
import path from "node:path";

/**
 * WHATWG Fetch restricted ports that browsers refuse to connect to over HTTP(S).
 * Derived from https://fetch.spec.whatwg.org/#port-blocking (non-privileged subset >= 1024).
 */
export const BROWSER_BLOCKED_PORTS: ReadonlySet<number> = new Set([
  1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669,
  6697, 10080,
]);

export type WorktreePorts = {
  readonly slot: number;
  readonly web: number;
  readonly api: number;
  readonly db: number;
  readonly cache: number;
  readonly otel: number;
};

/**
 * Compute deterministic, collision-resistant local ports for any git worktree path so
 * multiple parallel agent worktrees can run dev servers, databases, and telemetry side by side
 * without port clashes or browser Fetch-blocked ports (such as `10080`).
 */
export function portsOf(worktreePath: string, basePort: number = 10_000): WorktreePorts {
  if (!Number.isInteger(basePort) || basePort < 1024 || basePort + 8_000 > 65_535) {
    throw new RangeError(`basePort must be an integer in [1024, 57535], received ${String(basePort)}`);
  }
  const normalized = path.resolve(worktreePath);
  const digest = createHash("sha256").update(normalized).digest();
  // 800 deterministic slots spaced by 10 ports each (basePort .. basePort + 7999)
  const rawSlot = digest.readUInt16BE(0) % 800;

  let slot = rawSlot;
  for (let attempts = 0; attempts < 800; attempts += 1) {
    const offset = basePort + slot * 10;
    const candidate: WorktreePorts = {
      slot,
      web: offset,
      api: offset + 1,
      db: offset + 2,
      cache: offset + 3,
      otel: offset + 4,
    };
    const values = [candidate.web, candidate.api, candidate.db, candidate.cache, candidate.otel];
    if (!values.some((port) => BROWSER_BLOCKED_PORTS.has(port))) {
      return candidate;
    }
    slot = (slot + 1) % 800;
  }

  throw new Error(`Unable to allocate browser-safe ports starting from ${String(basePort)}`);
}

/**
 * Produce a Compose-safe deterministic project name (`[a-z0-9_-]`) scoped to a worktree.
 */
export function composeProjectOf(prefix: string, worktreePath: string): string {
  const safePrefix = prefix
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "") || "app";
  const hash = createHash("sha256").update(path.resolve(worktreePath)).digest("hex").slice(0, 8);
  return `${safePrefix}-${hash}`;
}

export type WorktreeState = {
  readonly path: string;
  readonly project: string;
  readonly existsOnDisk: boolean;
  readonly mergedIntoMain: boolean;
};

export type GcAction = {
  readonly kind: "compose-down" | "worktree-remove";
  readonly target: string;
  readonly command: readonly string[];
  readonly reason: string;
};

/**
 * Plan stale Compose project and merged-worktree cleanup.
 * Returns executable argv arrays without running anything so callers stay dry-run by default
 * and require explicit `--apply` before removing resources.
 */
export function planWorktreeGc(states: readonly WorktreeState[]): readonly GcAction[] {
  const actions: GcAction[] = [];

  for (const state of states) {
    if (!state.existsOnDisk) {
      actions.push({
        kind: "compose-down",
        target: state.project,
        command: ["docker", "compose", "-p", state.project, "down", "--remove-orphans"],
        reason: "worktree path no longer exists on disk",
      });
      continue;
    }

    if (state.mergedIntoMain) {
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
export function isOwnedProcess(
  recorded: RecordedPid,
  liveCommandLine: string | undefined,
): boolean {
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
