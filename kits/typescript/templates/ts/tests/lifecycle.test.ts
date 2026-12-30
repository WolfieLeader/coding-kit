import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { join } from "node:path";
import process from "node:process";

import { describe, expect, it } from "vitest";

import { createLifecycle, type ShutdownResult } from "../lifecycle.ts";

describe("lifecycle", () => {
  it("runs shutdown hooks in reverse registration (LIFO) order and is idempotent", async () => {
    const emitter = new EventEmitter();
    const order: string[] = [];
    const completed: ShutdownResult[] = [];

    const lifecycle = createLifecycle({
      target: emitter,
      timeoutMs: 1_000,
      onComplete: (result) => completed.push(result),
    });

    lifecycle.onShutdown("database", async () => {
      order.push("database");
    });
    lifecycle.onShutdown("http-server", async () => {
      order.push("http-server");
    });

    const first = lifecycle.shutdown("SIGTERM");
    const second = lifecycle.shutdown("SIGINT");
    expect(first).toBe(second);

    const result = await first;
    expect(result).toStrictEqual({
      signal: "SIGTERM",
      timedOut: false,
      errors: [],
    });
    expect(order).toStrictEqual(["http-server", "database"]);
    expect(completed).toHaveLength(1);
    expect(lifecycle.isShuttingDown()).toBe(true);
    expect(emitter.listenerCount("SIGINT")).toBe(0);
    expect(emitter.listenerCount("SIGTERM")).toBe(0);
  });

  it("handles OS signals via target emitter and collects hook errors without aborting remaining hooks", async () => {
    const emitter = new EventEmitter();
    const order: string[] = [];
    let resolved: ShutdownResult | undefined;

    const lifecycle = createLifecycle({
      target: emitter,
      timeoutMs: 1_000,
      onComplete: (result) => {
        resolved = result;
      },
    });

    lifecycle.onShutdown("db", () => {
      order.push("db");
    });
    lifecycle.onShutdown("failing-worker", () => {
      order.push("failing-worker");
      throw new Error("flush failed");
    });

    emitter.emit("SIGINT");
    const result = await lifecycle.shutdown();

    expect(result.signal).toBe("SIGINT");
    expect(result.timedOut).toBe(false);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.name).toBe("failing-worker");
    expect(order).toStrictEqual(["failing-worker", "db"]);
    expect(resolved?.signal).toBe("SIGINT");
  });

  it("bounds hanging hooks with the configured drain timeout", async () => {
    const emitter = new EventEmitter();
    const lifecycle = createLifecycle({
      target: emitter,
      timeoutMs: 25,
      onComplete: () => {},
    });

    lifecycle.onShutdown("stuck", () => new Promise<void>(() => {}));

    const result = await lifecycle.shutdown("SIGTERM");
    expect(result.timedOut).toBe(true);
    expect(result.signal).toBe("SIGTERM");
  });

  it("says that a hook hangs also when nothing else keeps the process alive", () => {
    const source = `
      const { createLifecycle } = await import("./lifecycle.ts");
      const onComplete = ({ timedOut }) => console.log("timed out:", timedOut);
      const lifecycle = createLifecycle({ timeoutMs: 25, onComplete });
      lifecycle.onShutdown("stuck", () => new Promise(() => {}));
      void lifecycle.shutdown();`;
    const { stdout } = spawnSync(process.execPath, ["--input-type=module", "-e", source], {
      cwd: join(import.meta.dirname, ".."),
      encoding: "utf8",
    });
    expect(stdout).toBe("timed out: true\n");
  });

  it("removes signal listeners on dispose", () => {
    const emitter = new EventEmitter();
    const lifecycle = createLifecycle({ target: emitter, onComplete: () => {} });
    expect(emitter.listenerCount("SIGINT")).toBe(1);
    expect(emitter.listenerCount("SIGTERM")).toBe(1);

    lifecycle.dispose();
    expect(emitter.listenerCount("SIGINT")).toBe(0);
    expect(emitter.listenerCount("SIGTERM")).toBe(0);
  });
});
