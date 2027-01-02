import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { errorMonitor, once } from "node:events";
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

export type RunWithSecretOptions = {
  readonly command: string;
  readonly args?: readonly string[];
  /** Goes to the command's stdin. */
  readonly secretInput?: string;
  /** Goes to the command's environment, on top of ours. Only secrets: each value is looked for in `args`. */
  readonly secretEnv?: Readonly<Record<string, string>>;
  /** All that anyone learns about a failure, so say what was tried and what to do. */
  readonly failureMessage: string;
  /** Whole milliseconds before the command is stopped (default: 30_000). Give a prompt that a person answers more. */
  readonly timeoutMs?: number;
  /** The scope that stops the command when this process ends (default: one of its own). */
  readonly scope?: ProcessScope;
};

/** Above it, Node waits 1 ms (https://nodejs.org/api/timers.html#settimeoutcallback-delay-args). */
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

export type SecretRunResult =
  | { readonly ok: true; readonly stdout: string }
  | { readonly ok: false; readonly error: string };

/**
 * Run a command that needs a secret, and keep the secret out of every log and transcript.
 *
 * - It gets the secret through stdin or its environment. Everyone on the computer can read a command's arguments.
 * - Its stderr is thrown away, and after a failure its stdout too: you get `failureMessage` and nothing else.
 * - When it works, the secret is replaced in its stdout.
 *
 * It throws only for a mistake in the call: a secret in the arguments or in the message, an empty one, or a time limit
 * that Node can't wait for. It looks for the whole secret, as it is and as `JSON.stringify` writes it. So it doesn't
 * find a part of it, or the same in base64 or in a URL (`%2F`). The command can still do what it wants with the
 * secret: give it only to one that you trust.
 */
export async function runWithSecret(options: RunWithSecretOptions): Promise<SecretRunResult> {
  const { command, args = [], secretInput, secretEnv = {}, failureMessage, timeoutMs = 30_000 } = options;
  // A file or a pipe often adds a line end, which is no part of the secret.
  const secrets = [secretInput ?? [], Object.values(secretEnv)].flat().map((secret) => secret.trim());
  if (secrets.includes("")) throw new Error("runWithSecret: a secret is empty");
  // The longest first: a secret can be the start of another one, and JSON adds a \ before a quote and a line end.
  const forms = secrets
    .flatMap((secret) => [secret, JSON.stringify(secret).slice(1, -1)])
    .toSorted((a, b) => b.length - a.length);
  if ([command, ...args, failureMessage].some((text) => forms.some((form) => text.includes(form)))) {
    throw new Error("runWithSecret: the command, its arguments or the message holds the secret");
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) {
    throw new Error(`runWithSecret: timeoutMs is a whole number from 1 to ${String(MAX_TIMEOUT_MS)}`);
  }

  const scope = options.scope ?? new ProcessScope();
  try {
    const child = scope.spawn(command, args, {
      env: { ...process.env, ...secretEnv },
      stdio: [secretInput === undefined ? "ignore" : "pipe", "pipe", "ignore"],
    });
    const stdout = await outputOf(child, secretInput, timeoutMs);
    if (stdout === undefined) return { ok: false, error: failureMessage };
    return { ok: true, stdout: forms.reduce((text, form) => text.replaceAll(form, "[REDACTED]"), stdout) };
  } catch {
    // Without the error: Node prints a value in it that it can't pass on.
    return { ok: false, error: failureMessage };
  } finally {
    if (options.scope === undefined) await scope.dispose();
  }
}

/** What the command prints, or undefined when it fails or takes too long. */
async function outputOf(
  child: ChildProcess,
  input: string | undefined,
  timeoutMs: number,
): Promise<string | undefined> {
  let stdout = "";
  child.stdout?.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
  // A command that doesn't read its input closes it. Its exit code says if that was fine.
  child.stdin?.on("error", () => undefined).end(input);
  // Node also tells here that it may not stop the command, such as one that runs with sudo.
  child.on("error", () => undefined);
  try {
    const closed: unknown[] = await once(child, "close", { signal: AbortSignal.timeout(timeoutMs) });
    return closed[0] === 0 ? stdout : undefined;
  } catch {
    // It can't start, or its time is over.
    await terminateChild(child, 3_000, process.platform !== "win32");
    return undefined;
  }
}
