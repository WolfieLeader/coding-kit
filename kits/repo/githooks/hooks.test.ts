import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

const hooks = resolve(import.meta.dirname);
const dirs: string[] = [];
/** Built here, so that the hook does not refuse this file. */
const ALICE = `/${["Users", "alice", "src"].join("/")}`;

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

function prePush(
  dir: string,
  sha: string,
  hook = join(dir, ".githooks", "pre-push"),
  env: NodeJS.ProcessEnv = process.env,
): { readonly status: number | null; readonly stderr: string } {
  const res = spawnSync("sh", [hook, "origin", "git@example.com:repo.git"], {
    cwd: dir,
    encoding: "utf8",
    env,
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
    expect(res.stderr).toContain("Can't find package.json");
  });

  // In a linked worktree git gives a hook GIT_DIR, and then `git -C <folder>` still changes the repository of the push.
  it("keeps what the checks do with git out of the repository", () => {
    const { dir } = repo("fix: a");
    const [worktree, remote, other] = ["wt", "remote", "other"].map((name) =>
      join(dir, "..", `${basename(dir)}-${name}`),
    );
    if (worktree === undefined || remote === undefined || other === undefined) throw new Error("no folders");
    dirs.push(worktree, remote, other);
    git(dir, "worktree", "add", "-q", "-b", "side", worktree);
    git(dir, "init", "-q", "--bare", remote);
    git(dir, "init", "-q", other);
    git(dir, "remote", "add", "origin", remote);
    const verify = `git -C "${other}" config core.bare true`;
    writeFileSync(join(worktree, "package.json"), JSON.stringify({ scripts: { verify } }));

    git(worktree, "-c", `core.hooksPath=${join(dir, ".githooks")}`, "push", "-q", "origin", "side");
    expect(git(remote, "branch", "--list", "side")).toBe("side");
    expect(git(dir, "config", "core.bare")).toBe("false");
    expect(git(other, "config", "core.bare")).toBe("true");
  });

  it("scans for private terms from a linked worktree", () => {
    const { dir } = repo("fix: a");
    writeFileSync(join(dir, ".git", "info", "private-terms"), "acme-internal\n");
    const worktree = join(dir, "..", `${basename(dir)}-wt`);
    dirs.push(worktree);
    git(dir, "worktree", "add", "-q", "-b", "other", worktree);
    git(worktree, "commit", "-q", "-n", "--allow-empty", "-m", "fix: name acme-internal");

    const res = prePush(worktree, git(worktree, "rev-parse", "HEAD"), join(dir, ".githooks", "pre-push"));
    expect(res.stderr).toContain("matched a private term");
  });

  it("scans commits that another remote already has", () => {
    const { dir } = repo("fix: a");
    writeFileSync(join(dir, ".git", "info", "private-terms"), "acme-internal\n");
    git(dir, "commit", "-q", "-n", "--allow-empty", "-m", "fix: name acme-internal");
    const sha = git(dir, "rev-parse", "HEAD");
    for (const remote of ["origin", "private"]) git(dir, "remote", "add", remote, `git@example.com:${remote}.git`);

    git(dir, "update-ref", "refs/remotes/private/feature", sha);
    expect(prePush(dir, sha).stderr).toContain("matched a private term");
    git(dir, "update-ref", "refs/remotes/origin/feature", sha);
    expect(prePush(dir, sha).stderr).not.toContain("matched a private term");
  });

  it("reads the message of a commit that another remote already has", () => {
    const { dir, sha } = repo("wip");
    for (const remote of ["origin", "private"]) git(dir, "remote", "add", remote, `git@example.com:${remote}.git`);

    git(dir, "update-ref", "refs/remotes/private/feature", sha);
    const refused = prePush(dir, sha).stderr;
    expect(refused).toContain(`commit ${sha.slice(0, 12)}`);
    expect(refused).toContain("run git fetch origin first");
    git(dir, "update-ref", "refs/remotes/origin/feature", sha);
    expect(prePush(dir, sha).stderr).toContain("Can't find package.json");
  });

  it("reads a remote it never fetched as empty, and says how to fix that", () => {
    const { dir } = repo("fix: a");
    writeFileSync(join(dir, "notes.txt"), `see ${ALICE}\n`);
    git(dir, "add", "notes.txt");
    git(dir, "commit", "-q", "-n", "-m", "docs: add notes");
    git(dir, "remote", "add", "upstream", "git@example.com:upstream.git");
    git(dir, "update-ref", "refs/remotes/upstream/main", "HEAD");
    git(dir, "commit", "-q", "-n", "--allow-empty", "-m", "fix: b");
    const sha = git(dir, "rev-parse", "HEAD");

    const first = prePush(dir, sha).stderr;
    expect(first).toContain("workstation path");
    expect(first).toContain("run git fetch origin first");
    git(dir, "update-ref", "refs/remotes/origin/main", "HEAD~1");
    expect(prePush(dir, sha).stderr).toContain("Can't find package.json");
  });

  it("reads a line with a byte that is not UTF-8", () => {
    const { dir } = repo("fix: a");
    writeFileSync(join(dir, ".git", "info", "private-terms"), "acme-internal\n");
    writeFileSync(join(dir, "notes.txt"), Buffer.from("caf\u00E9 acme-internal\n", "latin1"));
    git(dir, "add", "notes.txt");
    git(dir, "commit", "-q", "-n", "-m", "docs: add notes");
    const env = { ...process.env, LC_ALL: "en_US.UTF-8" };
    expect(prePush(dir, git(dir, "rev-parse", "HEAD"), undefined, env).stderr).toContain("matched a private term");
  });

  it("reads a diff that git colors", () => {
    const { dir } = repo("fix: a");
    git(dir, "config", "color.ui", "always");
    writeFileSync(join(dir, "notes.txt"), `see ${ALICE}\n`);
    git(dir, "add", "notes.txt");
    git(dir, "commit", "-q", "-n", "-m", "docs: add notes");
    expect(prePush(dir, git(dir, "rev-parse", "HEAD")).stderr).toContain("workstation path");
  });

  it.each([
    ["not what it merged", "", "Can't find package.json"],
    ["what it wrote itself", `and ${ALICE}/b\n`, "workstation path"],
  ])("reads of a merge commit %s", (_, wrote, says) => {
    const { dir } = repo("fix: a");
    writeFileSync(join(dir, ".git", "info", "private-terms"), "alice\n");
    const commit = (text: string): void => {
      writeFileSync(join(dir, "notes.txt"), text);
      git(dir, "add", "notes.txt");
      git(dir, "commit", "-q", "-n", "-m", "docs: write notes");
    };
    commit("one\n");
    git(dir, "checkout", "-q", "-b", "theirs");
    commit(`see ${ALICE}\n`);
    git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
    git(dir, "checkout", "-q", "feature");
    commit("two\n");
    spawnSync("git", ["merge", "-q", "theirs"], { cwd: dir });
    commit(`see ${ALICE}\n${wrote}two\n`);
    expect(prePush(dir, git(dir, "rev-parse", "HEAD")).stderr).toContain(says);
  });

  it("reads a commit whose change a merge threw away", () => {
    const { dir } = repo("fix: a");
    git(dir, "checkout", "-q", "-b", "dropped");
    writeFileSync(join(dir, "notes.txt"), `see ${ALICE}\n`);
    git(dir, "add", "notes.txt");
    git(dir, "commit", "-q", "-n", "-m", "docs: add notes");
    git(dir, "checkout", "-q", "feature");
    git(dir, "commit", "-q", "-n", "--allow-empty", "-m", "fix: b");
    git(dir, "merge", "-q", "-s", "ours", "-m", "Merge branch 'dropped'", "dropped");
    expect(prePush(dir, git(dir, "rev-parse", "HEAD")).stderr).toContain("workstation path");
  });

  it("refuses to push past a list of private terms it can't read", () => {
    const { dir, sha } = repo("fix: a");
    writeFileSync(join(dir, ".git", "info", "private-terms"), "acme(\n");
    expect(prePush(dir, sha).stderr).toContain("can't read");
  });

  it("scans a file that .gitattributes calls binary", () => {
    const { dir } = repo("fix: a");
    writeFileSync(join(dir, ".git", "info", "private-terms"), "acme-internal\n");
    writeFileSync(join(dir, ".gitattributes"), "*.txt binary\n");
    writeFileSync(join(dir, "notes.txt"), "acme-internal \0\n");
    git(dir, "add", ".");
    git(dir, "commit", "-q", "-m", "docs: add notes");
    expect(prePush(dir, git(dir, "rev-parse", "HEAD")).stderr).toContain("matched a private term");
  });

  it("refuses the pusher's own home folder, and passes a container's", () => {
    const { dir } = repo("fix: a");
    const home = "/home/alice";
    // On macOS the system mounts /home on demand, so each git that looks there for its settings would wait.
    const env = { ...process.env, HOME: home, GIT_CONFIG_GLOBAL: "/dev/null" };
    writeFileSync(join(dir, "Dockerfile"), "WORKDIR /home/node/app\n");
    git(dir, "add", "Dockerfile");
    git(dir, "commit", "-q", "-m", "build: add a Dockerfile");
    const clean = prePush(dir, git(dir, "rev-parse", "HEAD"), undefined, env);
    expect(clean.stderr).not.toContain("workstation path");

    writeFileSync(join(dir, "notes.txt"), `see ${home}/src/app\n`);
    git(dir, "add", "notes.txt");
    git(dir, "commit", "-q", "-m", "docs: add notes");
    const leaked = prePush(dir, git(dir, "rev-parse", "HEAD"), undefined, env);
    expect(leaked.stderr).toContain("workstation path");
  });
});

describe("commit-msg", () => {
  function commitMsg(message: string): { readonly status: number | null; readonly stderr: string } {
    const { dir } = repo("fix: a");
    writeFileSync(join(dir, "MSG"), message);
    const res = spawnSync("sh", [join(dir, ".githooks", "commit-msg"), "MSG"], { cwd: dir, encoding: "utf8" });

    return { status: res.status, stderr: res.stderr };
  }

  it.each([
    "fix(hooks): a\n\nCo-authored-by: Jane Abbott <jane@example.com>",
    "docs: say how the client is made\n\nIt is generated with [protoc](https://protobuf.dev), and assisted by hand.",
    "Merge branch 'main' into feature",
    "Merge remote-tracking branch 'origin/main' into feature",
    'Revert "fix(hooks): a"\n\nThis reverts commit 0123456789abcdef0123456789abcdef01234567.',
    'Reapply "fix(hooks): a"\n\nThis reverts commit 0123456789abcdef0123456789abcdef01234567.',
    "Merge branches 'a' and 'b' into feature",
    "docs: say where the connector comes from\n\nIt is generated with Airbyte.",
    "fix: a\n\nCo-authored-by: Claude Abbott <claude.abbott@example.com>",
    "fix: a\n\nCo-authored-by: Claude-Henri Codet <claude@example.com>",
    "fix: a\n\nCo-authored-by: Jean-Claude <jc@example.com>",
    "fix: a\n\nCo-authored-by: Marie Claude <mc@example.com>",
    "fix: a\n\nCo-authored-by: Claude, Jean <jc@example.com>",
    "fix: a\n\nCo-authored-by: Claude Лебедев <claude@example.com>",
    "fix: a\n\nCo-authored-by: Claude 王 <claude@example.com>",
    "fix: a\n\nCo-authored-by: claude42 <claude@example.com>",
    "fix: a\n\nAssisted-by: Jean-Claude Dupont <jc@example.com>",
    "fix: a\n\nAssisted-by: Jean-Claude",
    "fix: a\n\nAssisted-by: Claude Abbott <claude.abbott@example.com>",
    "fix: a\n\nCo-authored-by: Claude Viatte <claude@example.com>",
    "fix: a\n\nCo-authored-by: Ann (with Claude Abbott) <ann@example.com>",
  ])("accepts %j", (message) => {
    expect(commitMsg(message)).toStrictEqual({ status: 0, stderr: "" });
  });

  it.each([
    "fix: a\n\nCo-authored-by: renovate[bot] <bot@example.com>",
    "fix: a\n\nGenerated with [Claude Code](https://example.com)",
    "fix: a\n\nAssisted-by: Claude",
    "fix: a\n\nAssisted-by: Claude (Opus 5)",
    "fix: a\n\nGenerated-by: Claude/Opus",
    "fix: a\n\nCo-authored-by: Claude <claude@example.com>",
    "fix: a\n\nCo-authored-by: Claude Code <claude@example.com>",
    "fix: a\n\nCo-authored-by: Claude Fable 5 <claude@example.com>",
    "fix: a\n\nCo-authored-by: Claude (Opus) <claude@example.com>",
    "fix: a\n\nCo-authored-by: Claude Agent SDK <claude@example.com>",
    "fix: a\n\nCo-authored-by: Ann Lee via Claude <claude@example.com>",
    "fix: a\n\nCo-authored-by: ClaudeCode <claude@example.com>",
    "fix: a\n\nCo-authored-by: Claude 5 <claude@example.com>",
    "fix: a\n\nCo-authored-by: a tool (claude-sonnet) <claude@example.com>",
    "fix: a\n\nCo-authored-by: claude-opus-5 <claude@example.com>",
    ...[
      "@claude",
      '"Claude"',
      "🤖 Claude",
      "Claude.",
      "Claude.ai",
      "Claude [Opus]",
      "Claude: Opus 4",
      "Claude via Zed",
      "Claude Desktop",
      "AI (Claude)",
      "Ann Lee & Claude",
    ].map((name) => `fix: a\n\nCo-authored-by: ${name} <claude@example.com>`),
    ...[
      "Claude:sonnet-4.5",
      "Claude, GPT-5",
      "Claude Desktop",
      "Claude.",
      "Claude (via Zed)",
      "claude.ai/code",
      "Claude via Zed",
      "Claude\t",
      "Claude\r",
    ].flatMap((name) => [`fix: a\n\nAssisted-by: ${name}`, `fix: a\n\nGenerated-by: ${name}\n`]),
    "fix: a\r\n\r\nCo-authored-by: Claude <claude@example.com>\r\n",
    "fix: a\n\nThis was generated with AI.",
    "fix: a\n\nGenerated-by: Codex",
    "Merge",
    'Revert "wip',
    "update stuff",
  ])("refuses %j", (message) => {
    expect(commitMsg(message).status).toBe(1);
  });
});
