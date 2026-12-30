import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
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

  it("lets a command that can't start end a program that doesn't handle it", () => {
    const source =
      'const { ProcessScope } = await import("./subprocess.ts"); new ProcessScope().spawn("no-such-command");';
    const { status, stderr } = spawnSync(process.execPath, ["--input-type=module", "-e", source], {
      cwd: join(import.meta.dirname, ".."),
      encoding: "utf8",
    });
    expect(stderr).toContain("spawn no-such-command ENOENT");
    expect(status).toBe(1);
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

  it.each([
    ["two scopes", ""],
    ["a scope that is being disposed", "void newer.dispose();"],
  ])("on SIGTERM waits for the children of %s", async (_name, before) => {
    if (process.platform === "win32") return;
    const source = `
      const { ProcessScope } = await import("./subprocess.ts");
      const older = new ProcessScope({ graceMs: 300 });
      const newer = new ProcessScope({ graceMs: 300 });
      const quick = older.spawn("sleep", ["60"]);
      const script = "trap '' TERM; echo; while :; do sleep 0.1; done";
      const stubborn = newer.spawn("sh", ["-c", script], { stdio: ["ignore", "pipe", "ignore"] });
      stubborn.stdout.once("data", () => {
        ${before}
        console.log(quick.pid, stubborn.pid);
      });
      setInterval(() => {}, 1000);`;
    const parent = spawn(process.execPath, ["--input-type=module", "-e", source], {
      cwd: join(import.meta.dirname, ".."),
      stdio: ["ignore", "pipe", "inherit"],
    });
    const pids = await new Promise<number[]>((resolve) => {
      parent.stdout.once("data", (chunk: Buffer) => resolve(chunk.toString("utf8").trim().split(" ").map(Number)));
    });
    try {
      parent.kill("SIGTERM");
      expect(await once(parent, "exit")).toStrictEqual([null, "SIGTERM"]);
      for (const pid of pids) await vi.waitFor(() => expect(() => process.kill(-pid, 0)).toThrow("ESRCH"));
    } finally {
      for (const pid of pids) {
        try {
          process.kill(-pid, "SIGKILL");
        } catch {
          // Gone, as it should be.
        }
      }
    }
  });

  it("leaves no signal handler behind", async () => {
    const count = (): number => process.listenerCount("SIGINT") + process.listenerCount("SIGTERM");
    const before = count();
    const scopes = [new ProcessScope(), new ProcessScope()];
    expect(count()).toBe(before + 2);
    await Promise.all(scopes.map((scope) => scope.dispose()));
    expect(count()).toBe(before);
  });

  it.each([
    ["ends the process when it is alone", "", null, "SIGTERM"],
    [
      "waits for lifecycle.ts to finish",
      `const { createLifecycle } = await import("./lifecycle.ts");
       const lifecycle = createLifecycle({ onComplete: () => process.exit(0) });
       lifecycle.onShutdown("server", async () => { await new Promise((r) => setTimeout(r, 200)); console.log("drained"); });`,
      0,
      null,
    ],
  ])("on SIGTERM %s", async (_name, others, code, signal) => {
    if (process.platform === "win32") return;
    const script = (first: string, second: string): string =>
      `${first}; ${second}; setInterval(() => {}, 1000); console.log("ready");`;
    const scope = 'const { ProcessScope } = await import("./subprocess.ts"); new ProcessScope()';
    for (const source of [script(scope, others), script(others, scope)]) {
      const child = spawn(process.execPath, ["--input-type=module", "-e", source], {
        cwd: join(import.meta.dirname, ".."),
        stdio: ["ignore", "pipe", "inherit"],
      });
      let output = "";
      child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString("utf8")));
      await vi.waitFor(() => expect(output).toContain("ready"), 5_000);
      child.kill("SIGTERM");

      expect(await once(child, "exit")).toStrictEqual([code, signal]);
      expect(output.includes("drained")).toBe(others !== "");
    }
  });
});
