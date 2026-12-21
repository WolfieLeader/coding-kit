import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import process from "node:process";

export type ProcessScopeOptions = {
  /** Milliseconds to wait after `SIGTERM` before escalating to `SIGKILL` (default: 3_000). */
  readonly graceMs?: number;
  /** Attach `SIGINT`/`SIGTERM` handlers automatically (default: `true`). */
  readonly installSignalHandlers?: boolean;
};

/**
 * Enrolled child-process scope ensuring every spawned subprocess — including any grandchildren
 * spawned inside its process group on POSIX — is terminated cleanly on scope disposal or parent
 * `SIGINT`/`SIGTERM`.
 */
export class ProcessScope {
  readonly #children = new Set<ChildProcess>();
  readonly #detachedChildren = new WeakSet<ChildProcess>();
  readonly #graceMs: number;
  readonly #onSigInt: () => void;
  readonly #onSigTerm: () => void;
  readonly #signalsInstalled: boolean;
  #disposed = false;

  constructor(options: ProcessScopeOptions = {}) {
    this.#graceMs = Math.max(50, options.graceMs ?? 3_000);
    this.#signalsInstalled = options.installSignalHandlers ?? true;
    const handleSignal = (signal: NodeJS.Signals) => {
      void this.dispose().finally(() => {
        try {
          process.kill(process.pid, signal);
        } catch {
          process.exit(signal === "SIGINT" ? 130 : 143);
        }
      });
    };
    this.#onSigInt = () => handleSignal("SIGINT");
    this.#onSigTerm = () => handleSignal("SIGTERM");
    if (this.#signalsInstalled) {
      process.once("SIGINT", this.#onSigInt);
      process.once("SIGTERM", this.#onSigTerm);
    }
  }

  /** Number of currently tracked live child processes. */
  get activeCount(): number {
    return this.#children.size;
  }

  /**
   * Spawn a child process without a shell (`shell: false` always enforced) in its own POSIX
   * process group (`detached: true` on non-Windows) and enroll it in this scope for teardown.
   */
  spawn(
    command: string,
    args: readonly string[] = [],
    options: Omit<SpawnOptions, "shell"> = {},
  ): ChildProcess {
    if (this.#disposed) {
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

    const untrack = () => {
      this.#children.delete(child);
    };
    child.once("exit", untrack);
    child.once("error", untrack);

    return child;
  }

  /**
   * Gracefully terminate every enrolled child and its process group (`SIGTERM`, then `SIGKILL`
   * after `graceMs`). Safe to call multiple times.
   */
  async dispose(): Promise<void> {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    if (this.#signalsInstalled) {
      process.off("SIGINT", this.#onSigInt);
      process.off("SIGTERM", this.#onSigTerm);
    }

    const live = [...this.#children];
    this.#children.clear();
    await Promise.all(
      live.map((child) => terminateChild(child, this.#graceMs, this.#detachedChildren.has(child))),
    );
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await this.dispose();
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

async function terminateChild(child: ChildProcess, graceMs: number, isProcessGroup: boolean): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) {
    return;
  }

  await new Promise<void>((resolve) => {
    let settled = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (killTimer !== undefined) {
        clearTimeout(killTimer);
      }
      resolve();
    };

    child.once("exit", finish);
    child.once("error", finish);

    try {
      signalChildOrGroup(child, "SIGTERM", isProcessGroup);
    } catch {
      finish();
      return;
    }

    killTimer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) {
        try {
          signalChildOrGroup(child, "SIGKILL", isProcessGroup);
        } catch {
          // Process already exited between the check and kill().
        }
      }
      finish();
    }, graceMs);
  });
}
