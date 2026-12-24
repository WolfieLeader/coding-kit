export type ShutdownSignal = "SIGINT" | "SIGTERM";

export type ShutdownHook = () => void | Promise<void>;

export type ShutdownResult = {
  readonly signal: ShutdownSignal | "manual";
  readonly timedOut: boolean;
  readonly errors: readonly { readonly name: string; readonly error: unknown }[];
};

export type SignalEmitter = {
  on: (event: ShutdownSignal, listener: () => void) => unknown;
  off: (event: ShutdownSignal, listener: () => void) => unknown;
};

export type LifecycleOptions = {
  /** How long the hooks may take. It ends the wait for them, not the process. */
  readonly timeoutMs?: number;
  readonly signals?: readonly ShutdownSignal[];
  readonly target?: SignalEmitter;
  /**
   * End the process here: `(result) => process.exit(result.timedOut ? 1 : 0)`. Without it, a hook
   * that hangs or a connection that stays open keeps the process alive past the limit.
   */
  readonly onComplete: (result: ShutdownResult) => void;
};

export type LifecycleCoordinator = {
  readonly onShutdown: (name: string, hook: ShutdownHook) => void;
  readonly shutdown: (reason?: ShutdownSignal | "manual") => Promise<ShutdownResult>;
  readonly dispose: () => void;
  readonly isShuttingDown: () => boolean;
};

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_SIGNALS: readonly ShutdownSignal[] = ["SIGINT", "SIGTERM"];

/**
 * Coordinates graceful shutdown on SIGINT/SIGTERM with LIFO hook ordering and a bounded drain timeout.
 */
export function createLifecycle(options: LifecycleOptions): LifecycleCoordinator {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new RangeError("timeoutMs must be a positive finite number");
  }

  const signals = options.signals ?? DEFAULT_SIGNALS;
  const target: SignalEmitter = options.target ?? process;
  const hooks: { readonly name: string; readonly hook: ShutdownHook }[] = [];
  const listeners = new Map<ShutdownSignal, () => void>();
  let inflight: Promise<ShutdownResult> | undefined;

  const dispose = (): void => {
    for (const [signal, listener] of listeners) {
      target.off(signal, listener);
    }
    listeners.clear();
  };

  const runHooks = async (
    errors: { readonly name: string; readonly error: unknown }[],
  ): Promise<void> => {
    // Run in reverse registration order: stop ingress first, then drain workers, then close pools.
    for (let i = hooks.length - 1; i >= 0; i -= 1) {
      const entry = hooks[i];
      if (entry === undefined) {
        continue;
      }
      try {
        await entry.hook();
      } catch (error) {
        errors.push({ name: entry.name, error });
      }
    }
  };

  const shutdown = (reason: ShutdownSignal | "manual" = "manual"): Promise<ShutdownResult> => {
    if (inflight !== undefined) {
      return inflight;
    }

    dispose();

    inflight = (async () => {
      const errors: { readonly name: string; readonly error: unknown }[] = [];
      let timer: ReturnType<typeof setTimeout> | undefined;

      const timeoutPromise = new Promise<"timeout">((resolve) => {
        timer = setTimeout(() => resolve("timeout"), timeoutMs);
        timer.unref();
      });

      const outcome = await Promise.race([
        runHooks(errors).then(() => "done" as const),
        timeoutPromise,
      ]);

      if (timer !== undefined) {
        clearTimeout(timer);
      }

      const result: ShutdownResult = {
        signal: reason,
        timedOut: outcome === "timeout",
        errors,
      };
      options.onComplete(result);
      return result;
    })();

    return inflight;
  };

  for (const signal of signals) {
    const listener = (): void => {
      void shutdown(signal);
    };
    listeners.set(signal, listener);
    target.on(signal, listener);
  }

  return {
    onShutdown: (name, hook) => {
      hooks.push({ name, hook });
    },
    shutdown,
    dispose,
    isShuttingDown: () => inflight !== undefined,
  };
}
