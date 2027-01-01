import { ChildProcess, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import process from "node:process";

import { describe, expect, it, vi } from "vitest";

import { ProcessScope, type RunWithSecretOptions, runWithSecret } from "../subprocess.ts";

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

describe("runWithSecret", () => {
  const SECRET = "s3cr3t-value";
  const FAILED = { ok: false, error: "could not save the login" };
  const node = (source: string, options: Partial<RunWithSecretOptions>): RunWithSecretOptions => ({
    command: process.execPath,
    args: ["-e", source],
    failureMessage: FAILED.error,
    ...options,
  });
  /** Prints, as JSON, what it was given: its arguments, its input and the variable. */
  const REPORT = `
    let input = "";
    process.stdin.on("data", (chunk) => (input += chunk)).on("end", () => {
      const seen = (text = "") => text === ["s3cr3t", "value"].join("-");
      console.log(JSON.stringify({ args: process.argv.length, input: seen(input), env: seen(process.env.TOKEN) }));
    });`;

  it("gives the secret through stdin, and not as an argument", async () => {
    const result = await runWithSecret(node(REPORT, { secretInput: SECRET }));
    expect(result).toStrictEqual({ ok: true, stdout: '{"args":1,"input":true,"env":false}\n' });
  });

  it("gives the secret through the child's environment, and leaves ours alone", async () => {
    const result = await runWithSecret(node(REPORT, { secretEnv: { TOKEN: SECRET } }));
    expect(result).toStrictEqual({ ok: true, stdout: '{"args":1,"input":false,"env":true}\n' });
    expect(process.env["TOKEN"]).toBeUndefined();
  });

  it.each([
    ["in the arguments", { args: ["login", `--token=${SECRET}`] }],
    ["in the command", { command: `./${SECRET}` }],
    ["in the message for a failure", { failureMessage: `no login with ${SECRET}` }],
  ])("refuses a secret %s before it starts anything, without naming it", async (_name, options) => {
    const scope = new ProcessScope({ installSignalHandlers: false });
    const spawned = vi.spyOn(scope, "spawn");
    // With a line end, as a file or a pipe gives it.
    const call = runWithSecret(node("", { secretInput: `${SECRET}\n`, scope, ...options }));
    await expect(call).rejects.toThrow(/^runWithSecret: (?!.*s3cr3t)/);
    expect(spawned).not.toHaveBeenCalled();
  });

  it("refuses an empty secret, such as a variable that isn't set", async () => {
    await expect(runWithSecret(node("", { secretEnv: { TOKEN: " " } }))).rejects.toThrow(/^runWithSecret: .*empty/);
  });

  const LEAK = "console.log(process.env.TOKEN); console.error(process.env.TOKEN);";
  it.each([
    ["exits with an error", node(`${LEAK} process.exit(3);`, {})],
    ["is stopped by a signal", node(`${LEAK} process.kill(process.pid, "SIGKILL");`, {})],
    ["can't start", node("", { command: "no-such-command" })],
    ["gets a value that Node refuses to pass on, and prints", node("", { secretEnv: { TOKEN: `${SECRET}\0` } })],
  ])("says only the fixed message when the command %s", async (_name, options) => {
    const result = await runWithSecret({ secretEnv: { TOKEN: SECRET }, ...options });
    expect(result).toStrictEqual(FAILED);
  });

  it("stops a command that takes too long, and leaves the others of its scope", async () => {
    await using scope = new ProcessScope({ graceMs: 300, installSignalHandlers: false });
    const other = scope.spawn(process.execPath, ["-e", "setInterval(() => {}, 1000);"], { stdio: "ignore" });
    const hangs = node(`${LEAK} setInterval(() => {}, 1000);`, { secretInput: SECRET, timeoutMs: 300, scope });
    expect(await runWithSecret(hangs)).toStrictEqual(FAILED);
    expect(scope.activeCount).toBe(1);
    expect(other.exitCode).toBeNull();
  });

  it("takes the secret out of what a command that worked prints", async () => {
    const source = 'console.log("saved " + process.env.TOKEN + " as " + process.env.LONGER);';
    const secretEnv = { TOKEN: SECRET, LONGER: `${SECRET}-2` };
    const result = await runWithSecret(node(source, { secretEnv }));
    expect(result).toStrictEqual({ ok: true, stdout: "saved [REDACTED] as [REDACTED]\n" });
  });

  it.each([
    ["a key with line ends", "-----BEGIN KEY-----\nAbC/+dEf==\n-----END KEY-----"],
    ["a password with a quote and a backslash", 'pa"ss\\word'],
  ])("takes %s out of JSON that the command prints", async (_name, secret) => {
    const source = "console.log(JSON.stringify({ key: process.env.TOKEN })); console.log(process.env.TOKEN);";
    const result = await runWithSecret(node(source, { secretEnv: { TOKEN: `${secret}\n` } }));
    expect(result).toStrictEqual({ ok: true, stdout: '{"key":"[REDACTED]\\n"}\n[REDACTED]\n\n' });
  });

  it("refuses a secret that stands in the arguments as JSON", async () => {
    const secret = 'pa"ss\\word';
    const args = ["--data", JSON.stringify({ password: secret })];
    await expect(runWithSecret(node("", { args, secretInput: secret }))).rejects.toThrow(/^runWithSecret: /);
  });

  it.each([Number.POSITIVE_INFINITY, Number.NaN, 0, -1, 1.5, 2 ** 31])(
    "refuses a time limit of %s, with which Node would stop the command at once",
    async (timeoutMs) => {
      const scope = new ProcessScope({ installSignalHandlers: false });
      const spawned = vi.spyOn(scope, "spawn");
      const call = runWithSecret(node("", { secretInput: SECRET, timeoutMs, scope }));
      await expect(call).rejects.toThrow(/^runWithSecret: .*timeoutMs/);
      expect(spawned).not.toHaveBeenCalled();
    },
  );

  it("says only the fixed message when it isn't allowed to stop a command that takes too long", async () => {
    const refused = Object.assign(new Error("kill EPERM"), { code: "EPERM" });
    // What Node does when the command runs as another user, such as with sudo.
    const childKilled = vi.spyOn(ChildProcess.prototype, "kill").mockImplementation(function (this: ChildProcess) {
      this.emit("error", refused);
      return false;
    });
    const killed = vi.spyOn(process, "kill").mockImplementation(() => {
      throw refused;
    });
    try {
      const result = await runWithSecret(node("setTimeout(() => {}, 700);", { secretInput: SECRET, timeoutMs: 200 }));
      expect(result).toStrictEqual(FAILED);
      expect(childKilled).toHaveBeenCalled();
    } finally {
      childKilled.mockRestore();
      killed.mockRestore();
    }
  });

  it("goes by the exit code when the command doesn't read its input", async () => {
    const secretInput = SECRET.repeat(100_000);
    expect(await runWithSecret(node("process.exit(0);", { secretInput }))).toStrictEqual({ ok: true, stdout: "" });
    expect(await runWithSecret(node("process.exit(1);", { secretInput }))).toStrictEqual(FAILED);
  });

  it("lets nothing that the command prints reach the output of this process", () => {
    const source = `
      const { runWithSecret } = await import("./subprocess.ts");
      const args = ["-e", ${JSON.stringify(`${LEAK} process.exit(1);`)}];
      const secretEnv = { TOKEN: ["s3cr3t", "value"].join("-") };
      console.log(await runWithSecret({ command: process.execPath, args, secretEnv, failureMessage: "no login" }));`;
    const { status, stdout, stderr } = spawnSync(process.execPath, ["--input-type=module", "-e", source], {
      cwd: join(import.meta.dirname, ".."),
      encoding: "utf8",
    });
    expect({ status, stdout, stderr }).toStrictEqual({
      status: 0,
      stdout: "{ ok: false, error: 'no login' }\n",
      stderr: "",
    });
  });
});
