import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { errorMonitor } from "node:events";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";

export type ProcessScopeOptions = {
  /** Milliseconds to wait after `SIGTERM` before escalating to `SIGKILL` (default: 3_000). */
  readonly graceMs?: number;
  /** Attach `SIGINT`/`SIGTERM` handlers automatically (default: `true`). */
  readonly installSignalHandlers?: boolean;
};

/** The scopes that a signal ends. They share one listener for each signal, so that no scope ends the process early. */
const signalScopes = new Set<ProcessScope>();
const SIGNAL_LISTENERS = [
  ["SIGINT", () => void endScopes("SIGINT")],
  ["SIGTERM", () => void endScopes("SIGTERM")],
] as const;

function listen(): void {
  for (const [signal, listener] of SIGNAL_LISTENERS) {
    // First in the line, so that it sees the others before they take themselves off.
    if (!process.listeners(signal).includes(listener)) process.prependOnceListener(signal, listener);
  }
}

function stopListening(): void {
  for (const [signal, listener] of SIGNAL_LISTENERS) process.off(signal, listener);
}

async function endScopes(signal: NodeJS.Signals): Promise<void> {
  // A second Ctrl-C ends the process at once.
  stopListening();
  // Someone else shuts the process down too, such as `lifecycle.ts`: a second signal would cut that off.
  const isAlone = process.listenerCount(signal) === 0;
  await Promise.allSettled([...signalScopes].map((scope) => scope.dispose()));
  if (isAlone) endWith(signal);
}

/**
 * Enrolled child-process scope ensuring every spawned subprocess — including any grandchildren
 * spawned inside its process group on POSIX — is terminated cleanly on scope disposal or parent
 * `SIGINT`/`SIGTERM`.
 */
export class ProcessScope {
  readonly #children = new Set<ChildProcess>();
  readonly #detachedChildren = new WeakSet<ChildProcess>();
  readonly #graceMs: number;
  #disposal: Promise<void> | undefined;

  constructor(options: ProcessScopeOptions = {}) {
    this.#graceMs = Math.max(50, options.graceMs ?? 3_000);
    if (options.installSignalHandlers ?? true) {
      signalScopes.add(this);
      listen();
    }
  }

  /** Number of children that run, or left a process of their group behind that does. */
  get activeCount(): number {
    return [...this.#children].filter((child) => isAlive(child, this.#detachedChildren.has(child))).length;
  }

  /**
   * Spawn a child process without a shell (`shell: false` always enforced) in its own POSIX
   * process group (`detached: true` on non-Windows) and enroll it in this scope for teardown.
   */
  spawn(command: string, args: readonly string[] = [], options: Omit<SpawnOptions, "shell"> = {}): ChildProcess {
    if (this.#disposal !== undefined) {
      throw new Error("ProcessScope has already been disposed");
    }

    const useProcessGroup = options.detached ?? process.platform !== "win32";
    const child = spawn(command, [...args], {
      ...options,
      detached: useProcessGroup,
      shell: false,
    });
    this.#children.add(child);
    if (useProcessGroup) {
      this.#detachedChildren.add(child);
    }

    const untrackDead = (): void => {
      if (!isAlive(child, useProcessGroup)) this.#children.delete(child);
    };
    child.once("exit", untrackDead);
    // Only looks on: a listener for `error` would hide from you that the command can't start.
    child.once(errorMonitor, untrackDead);

    return child;
  }

  /**
   * Gracefully terminate every enrolled child and its process group (`SIGTERM`, then `SIGKILL`
   * after `graceMs`). Safe to call multiple times: each call waits for the same end.
   */
  dispose(): Promise<void> {
    this.#disposal ??= this.#terminateChildren();
    return this.#disposal;
  }

  async #terminateChildren(): Promise<void> {
    const live = [...this.#children];
    this.#children.clear();
    try {
      await Promise.all(live.map((child) => terminateChild(child, this.#graceMs, this.#detachedChildren.has(child))));
    } finally {
      // Only now: a signal in between has to wait for the children too.
      signalScopes.delete(this);
      if (signalScopes.size === 0) stopListening();
    }
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await this.dispose();
  }
}

function endWith(signal: NodeJS.Signals): void {
  try {
    process.kill(process.pid, signal);
  } catch {
    // The process can't signal itself here, so it ends with the code that the signal stands for.
    process.exit(signal === "SIGINT" ? 130 : 143);
  }
}

function signalChildOrGroup(child: ChildProcess, signal: NodeJS.Signals, isProcessGroup: boolean): void {
  if (isProcessGroup && process.platform !== "win32" && child.pid !== undefined) {
    try {
      process.kill(-child.pid, signal);
      return;
    } catch {
      // Fall through to direct child kill if the group already exited or is unsupported.
    }
  }
  child.kill(signal);
}

function isAlive(child: ChildProcess, isProcessGroup: boolean): boolean {
  if (child.pid === undefined) return false;
  if (child.exitCode === null && child.signalCode === null) return true;
  if (!isProcessGroup || process.platform === "win32") return false;
  try {
    // Signal 0 only asks whether the group has a process left.
    process.kill(-child.pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function terminateChild(child: ChildProcess, graceMs: number, isProcessGroup: boolean): Promise<void> {
  if (!isAlive(child, isProcessGroup)) return;
  signalChildOrGroup(child, "SIGTERM", isProcessGroup);

  const deadline = performance.now() + graceMs;
  while (isAlive(child, isProcessGroup) && performance.now() < deadline) {
    await sleep(20);
  }
  if (isAlive(child, isProcessGroup)) {
    signalChildOrGroup(child, "SIGKILL", isProcessGroup);
  }
}
