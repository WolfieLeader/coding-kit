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

  it("terminates spawned grandchildren via POSIX process group on dispose", async () => {
    if (process.platform === "win32") return;
    const scope = new ProcessScope({ graceMs: 500, installSignalHandlers: false });
    const child = scope.spawn(
      process.execPath,
      [
        "-e",
        "const { spawn } = require('node:child_process'); const gc = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000);'], { stdio: 'ignore' }); console.log(gc.pid); setInterval(() => {}, 1000);",
      ],
      { stdio: ["ignore", "pipe", "ignore"] },
    );

    const grandchildPid = await new Promise<number>((resolve, reject) => {
      let buf = "";
      child.stdout?.on("data", (chunk: Buffer) => {
        buf += chunk.toString("utf8");
        const line = buf.trim().split("\n")[0];
        if (line !== undefined && /^\d+$/.test(line)) {
          resolve(Number(line));
        }
      });
      child.once("error", reject);
    });

    await scope.dispose();
    // Wait briefly for OS reap, then confirm grandchild PID is dead.
    let alive = true;
    for (let i = 0; i < 20; i += 1) {
      try {
        process.kill(grandchildPid, 0);
        await new Promise((r) => setTimeout(r, 25));
      } catch {
        alive = false;
        break;
      }
    }
    expect(alive).toBe(false);
  });
});
