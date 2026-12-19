import { describe, expect, it } from "vitest";
import {
  BROWSER_BLOCKED_PORTS,
  composeProjectOf,
  isOwnedProcess,
  planWorktreeGc,
  portsOf,
} from "./local.ts";

describe("worktree local dev isolation", () => {
  it("allocates deterministic, collision-resistant ports and skips browser-blocked port 10080", () => {
    const a = portsOf("/workspace/repo/.worktrees/feat-a");
    const aAgain = portsOf("/workspace/repo/.worktrees/feat-a");
    const b = portsOf("/workspace/repo/.worktrees/feat-b");

    expect(a).toEqual(aAgain);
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
      { path: "/workspace/wt-active", project: "app-11111111", existsOnDisk: true, mergedIntoMain: false },
      { path: "/workspace/wt-gone", project: "app-22222222", existsOnDisk: false, mergedIntoMain: false },
      { path: "/workspace/wt-merged", project: "app-33333333", existsOnDisk: true, mergedIntoMain: true },
    ]);

    expect(actions.map((a) => `${a.kind}:${a.target}`)).toEqual([
      "compose-down:app-22222222",
      "compose-down:app-33333333",
      "worktree-remove:/workspace/wt-merged",
    ]);
    // Never includes `-v` (volume destruction) or `--force` in automated GC plans.
    for (const action of actions) {
      expect(action.command).not.toContain("-v");
      expect(action.command).not.toContain("--force");
    }
  });

  it("verifies PID ownership before sending a shutdown signal", () => {
    expect(
      isOwnedProcess({ pid: 42100, expectedCommandFragment: "vite --port 12340" }, "node /bin/vite --port 12340"),
    ).toBe(true);
    expect(
      isOwnedProcess({ pid: 42100, expectedCommandFragment: "vite --port 12340" }, "postgres: worker"),
    ).toBe(false);
    expect(isOwnedProcess({ pid: 42100, expectedCommandFragment: "" }, "anything")).toBe(false);
    expect(isOwnedProcess({ pid: 1, expectedCommandFragment: "init" }, "init")).toBe(false);
    expect(() => portsOf("/workspace/wt", 60_000)).toThrow(RangeError);
  });
});
