import { spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  BROWSER_BLOCKED_PORTS,
  composeProjectOf,
  inspectWorktreePorts,
  triggerScheduled,
  isOwnedProcess,
  planWorktreeGc,
  portsOf,
  reserveWorktreePorts,
} from "./local.ts";

/** What happens to a lockfile just before the code reads it, or writes the owner into it. */
const before = vi.hoisted(() => ({ read: (_file: unknown): void => {}, write: (): void => {} }));

vi.mock(import("node:fs"), async (original) => {
  const fs = await original();
  const openSync: typeof fs.openSync = (file, flags, mode) => {
    if ((Number(flags) & fs.constants.O_CREAT) === 0) before.read(file);
    return fs.openSync(file, flags, mode);
  };
  const writeSync: typeof fs.writeFileSync = (file, text, options) => {
    if (typeof file === "number") before.write();
    fs.writeFileSync(file, text, options);
  };
  return { ...fs, openSync, writeFileSync: writeSync };
});

describe("the lockfiles of worktree ports", () => {
  let folder = "";
  let lockDir = "";
  const mine = "/workspace/mine";
  const reserve = async (worktree = mine) => reserveWorktreePorts(worktree, { lockDir, probeTcp: false });

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), "coding-kit-locks-"));
    lockDir = path.join(folder, "slots");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    before.read = () => {};
    before.write = () => {};
    rmSync(folder, { recursive: true, force: true });
  });

  it.skipIf(process.platform === "win32")("keeps them where only this user can write", async () => {
    for (const [runtime, parent] of [
      [path.join(folder, "run"), path.join(folder, "run")],
      ["", path.join(folder, ".cache")],
    ] as const) {
      vi.stubEnv("HOME", folder);
      vi.stubEnv("XDG_RUNTIME_DIR", runtime);
      const { lockFile, release } = await reserveWorktreePorts(mine, { probeTcp: false });
      expect(path.dirname(lockFile)).toBe(path.join(parent, "coding-kit-worktree-slots"));
      expect(statSync(path.dirname(lockFile)).mode & 0o777).toBe(0o700);
      expect(statSync(lockFile).mode & 0o777).toBe(0o600);
      release();
    }
  });

  it("inspects without creating a directory, reserving a slot or moving an existing assignment", async () => {
    expect(inspectWorktreePorts(mine, { lockDir })).toStrictEqual({ ...portsOf(mine), reserved: false });
    expect(existsSync(lockDir)).toBe(false);
    const first = await reserve();
    writeFileSync(first.lockFile, "/workspace/other");
    const second = await reserve();
    expect(second.ports).not.toStrictEqual(first.ports);
    rmSync(first.lockFile);
    expect(inspectWorktreePorts(mine, { lockDir })).toStrictEqual({ ...second.ports, reserved: true });
    expect(readdirSync(lockDir)).toStrictEqual([path.basename(second.lockFile)]);
  });

  it("previews the slot that a reservation would take, and not one that another checkout has", async () => {
    const first = await reserve();
    writeFileSync(first.lockFile, "/workspace/other");
    const preview = inspectWorktreePorts(mine, { lockDir });
    expect(preview.reserved).toBe(false);
    expect(preview.slot).not.toBe(first.ports.slot);
    const { ports } = await reserve();
    expect(preview).toStrictEqual({ ...ports, reserved: false });
    expect(inspectWorktreePorts(mine, { lockDir })).toStrictEqual({ ...ports, reserved: true });
  });

  it("prints whether the ports are reserved", () => {
    const env = { ...process.env, XDG_RUNTIME_DIR: folder };
    const script = path.join(import.meta.dirname, "local.ts");
    const { stdout } = spawnSync(process.execPath, [script, "ports"], { cwd: folder, encoding: "utf8", env });
    expect(JSON.parse(stdout)).toMatchObject({ reserved: false });
  });

  it("takes a slot that its owner gives back while this one reads who has it", async () => {
    const { lockFile, ports } = await reserve();
    writeFileSync(lockFile, "/workspace/other\n");
    before.read = (file) => {
      if (file === lockFile) rmSync(lockFile, { force: true });
    };
    const taken = await reserve();
    expect(taken.ports).toStrictEqual(ports);
    before.read = () => {};
    expect(readFileSync(lockFile, "utf8")).toBe(`${mine}\n`);
  });

  it("leaves no empty lock behind when it can't write one", async () => {
    before.write = () => {
      throw new Error("ENOSPC: no space left on device");
    };
    await expect(reserve()).rejects.toThrow("ENOSPC");
    expect(readdirSync(lockDir)).toStrictEqual([]);
  });

  it("gives back only its own reservation, and only once", async () => {
    const first = await reserve();
    first.release();
    const second = await reserve();
    first.release();
    expect(existsSync(second.lockFile)).toBe(true);
    second.release();
    expect(existsSync(second.lockFile)).toBe(false);
  });

  it.skipIf(process.platform === "win32")("follows no symbolic link", async () => {
    const { lockFile, ports, release } = await reserve();
    release();
    const target = path.join(folder, "target");
    for (const text of [`${mine}\n`, undefined]) {
      rmSync(target, { force: true });
      rmSync(lockFile, { force: true });
      if (text !== undefined) writeFileSync(target, text);
      symlinkSync(target, lockFile);
      const next = await reserve();
      expect(next.ports.slot).not.toBe(ports.slot);
      next.release();
      expect(existsSync(target)).toBe(text !== undefined);
    }
  });
});

describe("worktree local dev isolation", () => {
  const idle = { current: false, locked: false, recent: false, busy: false };
  it("allocates deterministic, collision-resistant ports and skips browser-blocked port 10080", () => {
    const a = portsOf("/workspace/repo/.worktrees/feat-a");
    const aAgain = portsOf("/workspace/repo/.worktrees/feat-a");
    const b = portsOf("/workspace/repo/.worktrees/feat-b");

    expect(a).toStrictEqual(aAgain);
    expect(a.web).not.toBe(b.web);

    // Exhaustively verify 10080 is never returned even when basePort lands on it directly.
    for (let i = 0; i < 40; i += 1) {
      const ports = portsOf(`/workspace/repo/.worktrees/wt-${String(i)}`, 10_080);
      for (const port of [ports.web, ports.api, ports.db, ports.cache, ports.otel]) {
        expect(BROWSER_BLOCKED_PORTS.has(port)).toBe(false);
      }
    }
  });

  it("derives valid deterministic Compose project names per worktree", () => {
    const project = composeProjectOf("My App!", "/workspace/repo/.worktrees/feat-x");
    expect(project).toMatch(/^my-app-[0-9a-f]{8}$/);
    expect(project).toBe(composeProjectOf("My App!", "/workspace/repo/.worktrees/feat-x"));
    expect(project).not.toBe(composeProjectOf("My App!", "/workspace/repo/.worktrees/feat-y"));
  });

  it("plans non-destructive dry-run GC actions for orphaned and merged worktrees only", () => {
    const actions = planWorktreeGc([
      {
        path: "/workspace/wt-active",
        project: "app-11111111",
        existsOnDisk: true,
        mergedIntoMain: false,
        dirty: false,
        unpushedCommits: 0,
        ...idle,
      },
      {
        path: "/workspace/wt-gone",
        project: "app-22222222",
        existsOnDisk: false,
        mergedIntoMain: false,
        dirty: false,
        unpushedCommits: 0,
        ...idle,
      },
      {
        path: "/workspace/wt-merged",
        project: "app-33333333",
        existsOnDisk: true,
        mergedIntoMain: true,
        dirty: false,
        unpushedCommits: 0,
        ...idle,
      },
    ]);

    expect(actions.map((a) => `${a.kind}:${a.target}`)).toStrictEqual([
      "compose-down:app-22222222",
      "compose-down:app-33333333",
      "worktree-remove:/workspace/wt-merged",
      "worktree-prune:git-worktrees",
    ]);
    // Never includes `-v` (volume destruction) or `--force` in automated GC plans.
    for (const action of actions) {
      expect(action.command).not.toContain("-v");
      expect(action.command).not.toContain("--force");
    }
  });

  const noWork = { ...idle, dirty: false, unpushedCommits: 0 };
  const merged = { path: "/workspace/wt", project: "app-1", existsOnDisk: true, mergedIntoMain: true, ...noWork };
  const gone = { path: "/workspace/gone-a", project: "app-a", existsOnDisk: false, mergedIntoMain: false, ...noWork };
  const work = [
    { dirty: true },
    { unpushedCommits: 1 },
    { dirty: true, unpushedCommits: 2 },
    // Counts that no `git rev-list --count` prints: the caller failed to read them.
    { unpushedCommits: Number.NaN },
    { unpushedCommits: -1 },
    { unpushedCommits: Number.POSITIVE_INFINITY },
    { unpushedCommits: Number.NEGATIVE_INFINITY },
    { unpushedCommits: 1.5 },
  ];

  it.each(work)("leaves a merged worktree alone that still holds work: %o", (held) => {
    expect(planWorktreeGc([{ ...merged, ...held }])).toStrictEqual([]);
  });

  it.each(work)("prunes nothing while one missing worktree may only have moved, with work in it: %o", (held) => {
    const moved = { ...gone, path: "/workspace/moved", project: "app-m", ...held };
    const actions = planWorktreeGc([gone, moved]);
    expect(actions.map(({ kind, target }) => `${kind}:${target}`)).toStrictEqual([
      "compose-down:app-a",
      "compose-down:app-m",
    ]);
  });

  it.each(["current", "locked", "recent", "busy"])("protects a %s checkout, including missing worktrees", (flag) => {
    expect(
      planWorktreeGc([
        { ...merged, [flag]: true },
        { ...gone, [flag]: true },
      ]),
    ).toStrictEqual([]);
  });

  it("triggers each configured cron on loopback and reports failed requests", async () => {
    const calls: URL[] = [];
    const send = async (url: URL) => {
      calls.push(url);
      return new Response(null, { status: calls.length === 2 ? 503 : 200 });
    };
    const crons = ["*/5 * * * *", "0 1 * * *"];
    await expect(triggerScheduled(8080, crons, send)).rejects.toThrow("503");
    expect(calls.map((url) => url.searchParams.get("cron"))).toStrictEqual(crons);
    expect(calls.map((url) => url.origin)).toStrictEqual(["http://127.0.0.1:8080", "http://127.0.0.1:8080"]);
  });

  it("removes a merged worktree that holds no work", () => {
    const actions = planWorktreeGc([merged]);
    expect(actions.map(({ kind, target }) => `${kind}:${target}`)).toStrictEqual([
      "compose-down:app-1",
      "worktree-remove:/workspace/wt",
    ]);
  });

  it("prunes once, and last, however many worktrees are gone", () => {
    const actions = planWorktreeGc([gone, { ...gone, path: "/workspace/gone-b", project: "app-b" }, merged]);
    expect(actions.map(({ kind, target }) => `${kind}:${target}`)).toStrictEqual([
      "compose-down:app-a",
      "compose-down:app-b",
      "compose-down:app-1",
      "worktree-remove:/workspace/wt",
      "worktree-prune:git-worktrees",
    ]);
    expect(actions.at(-1)).toStrictEqual({
      kind: "worktree-prune",
      target: "git-worktrees",
      command: ["git", "worktree", "prune"],
      reason: "one or more worktree paths no longer exist on disk",
    });
  });

  it("verifies PID ownership before sending a shutdown signal", () => {
    expect(
      isOwnedProcess({ pid: 42100, expectedCommandFragment: "vite --port 12340" }, "node /bin/vite --port 12340"),
    ).toBe(true);
    expect(isOwnedProcess({ pid: 42100, expectedCommandFragment: "vite --port 12340" }, "postgres: worker")).toBe(
      false,
    );
    expect(isOwnedProcess({ pid: 42100, expectedCommandFragment: "" }, "anything")).toBe(false);
    expect(isOwnedProcess({ pid: 1, expectedCommandFragment: "init" }, "init")).toBe(false);
    expect(() => portsOf("/workspace/wt", 60_000)).toThrow(RangeError);
    expect(BROWSER_BLOCKED_PORTS.has(6679)).toBe(true);
  });

  it("finds a free slot with its probes, and leaves one where a server listens", async () => {
    const lockDir = mkdtempSync(path.join(tmpdir(), "coding-kit-slots-"));
    const server = createServer();
    try {
      const free = await reserveWorktreePorts("/workspace/probed", { lockDir });
      free.release();
      await once(server.listen(free.ports.db, "127.0.0.1"), "listening");

      const next = await reserveWorktreePorts("/workspace/probed", { lockDir });
      expect(next.ports.slot).not.toBe(free.ports.slot);
      expect(existsSync(free.lockFile)).toBe(false);
    } finally {
      server.close();
      rmSync(lockDir, { recursive: true, force: true });
    }
  });

  it("reserves collision-free ports via atomic lockfiles even when two worktree paths hash to the same slot", async () => {
    const lockDir = mkdtempSync(path.join(tmpdir(), "coding-kit-slots-"));
    try {
      // Find two distinct paths that hash to the exact same slot (pigeonhole guarantees <= 801 tries).
      const bySlot = new Map<number, string>();
      let pathA = "";
      let pathB = "";
      for (let i = 0; i < 2_000; i += 1) {
        const candidate = `/workspace/demo-${String(i)}`;
        const slot = portsOf(candidate).slot;
        const existing = bySlot.get(slot);
        if (existing !== undefined) {
          pathA = existing;
          pathB = candidate;
          break;
        }
        bySlot.set(slot, candidate);
      }
      expect(pathA).not.toBe("");
      expect(pathB).not.toBe("");

      const resA = await reserveWorktreePorts(pathA, { lockDir, probeTcp: false });
      const resB = await reserveWorktreePorts(pathB, { lockDir, probeTcp: false });
      try {
        expect(resA.ports.web).not.toBe(resB.ports.web);
        expect(resA.ports.slot).not.toBe(resB.ports.slot);

        // Idempotent re-reservation by the same worktree path keeps its lockfile intact.
        const resAAgain = await reserveWorktreePorts(pathA, { lockDir, probeTcp: true });
        expect(resAAgain.ports).toStrictEqual(resA.ports);
        expect(existsSync(resA.lockFile)).toBe(true);
      } finally {
        resA.release();
        resB.release();
      }
    } finally {
      rmSync(lockDir, { recursive: true, force: true });
    }
  });
});
