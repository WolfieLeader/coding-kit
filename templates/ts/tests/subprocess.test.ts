import process from "node:process";
import { describe, expect, it } from "vitest";
import { ProcessScope } from "../subprocess.ts";

describe("ProcessScope", () => {
  it("tracks spawned children, stops them cleanly on dispose, and rejects post-dispose spawns", async () => {
    const scope = new ProcessScope({ graceMs: 500, installSignalHandlers: false });
    const child = scope.spawn(process.execPath, ["-e", "setInterval(() => {}, 1000);"], {
      stdio: "ignore",
    });

    expect(scope.activeCount).toBe(1);
    expect(child.pid).toBeDefined();

    await scope.dispose();
    expect(scope.activeCount).toBe(0);
    expect(child.exitCode !== null || child.signalCode !== null).toBe(true);

    expect(() => scope.spawn(process.execPath, ["-v"])).toThrow(/already been disposed/);
  });

  it("untracks processes automatically when they exit on their own", async () => {
    const scope = new ProcessScope({ installSignalHandlers: false });
    const child = scope.spawn(process.execPath, ["-e", "process.exit(0);"], {
      stdio: "ignore",
    });

    await new Promise<void>((resolve) => {
      child.once("exit", () => resolve());
    });

    expect(scope.activeCount).toBe(0);
    await scope.dispose();
  });
});
