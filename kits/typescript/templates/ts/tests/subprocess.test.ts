import { once } from "node:events";
import process from "node:process";

import { describe, expect, it, vi } from "vitest";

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
    // The system may take a moment to clear a dead process, and signal 0 asks whether it is there.
    await vi.waitFor(() => expect(() => process.kill(grandchildPid, 0)).toThrow("ESRCH"));
  });

  it.each([
    ["ignores SIGTERM", "(trap '' TERM; while :; do sleep 0.1; done) > /dev/null & echo $!; wait"],
    ["outlives its parent", "sleep 60 > /dev/null & echo $!"],
  ])("stops a grandchild that %s", async (_name, script) => {
    if (process.platform === "win32") return;
    const scope = new ProcessScope({ graceMs: 300, installSignalHandlers: false });
    const child = scope.spawn("sh", ["-c", script], { stdio: ["ignore", "pipe", "ignore"] });
    const grandchildPid = await new Promise<number>((resolve) => {
      child.stdout?.once("data", (chunk: Buffer) => resolve(Number(chunk.toString("utf8"))));
    });
    if (child.exitCode === null && !script.endsWith("wait")) await once(child, "exit");

    try {
      expect(scope.activeCount).toBe(1);
      await scope.dispose();
      await vi.waitFor(() => expect(() => process.kill(grandchildPid, 0)).toThrow("ESRCH"));
    } finally {
      try {
        process.kill(grandchildPid, "SIGKILL");
      } catch {
        // Gone, as it should be.
      }
    }
  });
});
