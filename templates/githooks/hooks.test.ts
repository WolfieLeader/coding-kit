import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const hooks = resolve(import.meta.dirname);
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function git(dir: string, ...args: string[]): string {
  return execFileSync("git", args, {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
  }).trim();
}

// repo makes a repository with the hooks installed and one commit on a
// feature branch, committed with -n so commit-msg never saw its message.
function repo(message: string): { readonly dir: string; readonly sha: string } {
  const dir = mkdtempSync(join(tmpdir(), "hooks-"));
  dirs.push(dir);
  mkdirSync(join(dir, ".githooks"));
  for (const hook of ["commit-msg", "pre-push"]) {
    copyFileSync(join(hooks, hook), join(dir, ".githooks", hook));
  }
  git(dir, "init", "-q", "-b", "feature");
  git(dir, "config", "user.name", "Test");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "core.hooksPath", ".githooks");
  git(dir, "commit", "-q", "-n", "--allow-empty", "-m", message);

  return { dir, sha: git(dir, "rev-parse", "HEAD") };
}

function prePush(dir: string, sha: string): { readonly status: number | null; readonly stderr: string } {
  const res = spawnSync("sh", [".githooks/pre-push", "origin", "git@example.com:repo.git"], {
    cwd: dir,
    encoding: "utf8",
    input: `refs/heads/feature ${sha} refs/heads/feature ${"0".repeat(40)}\n`,
  });

  return { status: res.status, stderr: res.stderr };
}

describe("pre-push", () => {
  // git commit -n skips commit-msg, so pre-push reads each message again.
  it("refuses a commit whose message commit-msg would refuse", () => {
    const { dir, sha } = repo("wip");
    const res = prePush(dir, sha);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain(`commit ${sha.slice(0, 12)}`);
  });

  it("refuses an attribution trailer", () => {
    const { dir, sha } = repo("fix: a\n\nCo-Authored-By: Claude <noreply@example.com>");
    expect(prePush(dir, sha).stderr).toContain("attribution trailers are not allowed");
  });

  it("passes a good message on to the next check", () => {
    const { dir, sha } = repo("fix(hooks): check messages again");
    const res = prePush(dir, sha);
    expect(res.stderr).not.toContain("commit-msg");
    expect(res.stderr).toContain("missing scripts/verify.ts");
  });
});
