import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

/** A repository with the hooks installed and no commit. */
function newRepo(branch: string): string {
  const dir = mkdtempSync(join(tmpdir(), "hooks-"));
  dirs.push(dir);
  mkdirSync(join(dir, ".githooks"));
  for (const hook of ["commit-msg", "pre-push"]) {
    copyFileSync(join(hooks, hook), join(dir, ".githooks", hook));
  }
  git(dir, "init", "-q", "-b", branch);
  git(dir, "config", "user.name", "Test");
  git(dir, "config", "user.email", "test@example.com");
  git(dir, "config", "core.hooksPath", ".githooks");

  return dir;
}

// repo makes a repository with the hooks installed and one commit on a
// feature branch, committed with -n so commit-msg never saw its message.
function repo(message: string): { readonly dir: string; readonly sha: string } {
  const dir = newRepo("feature");
  git(dir, "commit", "-q", "-n", "--allow-empty", "-m", message);

  return { dir, sha: git(dir, "rev-parse", "HEAD") };
}

interface Result {
  readonly status: number | null;
  readonly stderr: string;
}

/** What git writes for a branch that one side does not have: https://git-scm.com/docs/githooks#_pre_push */
const NONE = "0".repeat(40);
/** Where a push ends that every other check lets through. */
const NO_VERIFY = "found neither package.json nor Makefile";

/** Runs pre-push with `refs`, the lines that git gives it. */
function pushRefs(
  dir: string,
  refs: readonly string[],
  hook = join(dir, ".githooks", "pre-push"),
  env: NodeJS.ProcessEnv = process.env,
  url = "git@example.com:repo.git",
): Result {
  const res = spawnSync("sh", [hook, "origin", url], {
    cwd: dir,
    encoding: "utf8",
    env,
    input: refs.map((ref) => `${ref}\n`).join(""),
  });

  return { status: res.status, stderr: res.stderr };
}

function prePush(dir: string, sha: string, hook?: string, env?: NodeJS.ProcessEnv): Result {
  return pushRefs(dir, [`refs/heads/feature ${sha} refs/heads/feature ${NONE}`], hook, env);
}

describe("pre-push", () => {
  /** A stack: `feature` is checked out, `upper` is built on it, and `beside` on the commit before it. */
  function stack(): { readonly dir: string; readonly line: (branch: string) => string } {
    const { dir } = repo("feat: start");
    writeFileSync(join(dir, "Makefile"), "verify:\n\t@echo checked >>checked.txt\n");
    writeFileSync(join(dir, "file"), "one");
    git(dir, "add", "Makefile", "file");
    git(dir, "commit", "-q", "-m", "build: add checks");
    git(dir, "switch", "-q", "-c", "beside", "HEAD~1");
    git(dir, "commit", "-q", "--allow-empty", "-m", "fix: beside");
    git(dir, "switch", "-q", "-c", "upper", "feature");
    git(dir, "commit", "-q", "--allow-empty", "-m", "fix: upper");
    git(dir, "switch", "-q", "feature");
    const line = (branch: string): string =>
      `refs/heads/${branch} ${git(dir, "rev-parse", branch)} refs/heads/${branch} ${NONE}`;
    return { dir, line };
  }
  const checked = (dir: string): boolean => existsSync(join(dir, "checked.txt"));

  it("checks HEAD and its ancestors, even with several updates", () => {
    const { dir, sha } = repo("feat: start");
    git(dir, "commit", "--allow-empty", "-m", "fix: next");
    expect(prePush(dir, sha).stderr).toContain(NO_VERIFY);
    const { dir: other, line } = stack();
    const res = pushRefs(other, [line("feature"), line("beside")]);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("refs/heads/beside is not in line with HEAD");
  });

  const ALLOW = { ...process.env, ALLOW_PUSH_AHEAD: "1" };

  it.each([undefined, "", "0"])("refuses the branch above in a stack when ALLOW_PUSH_AHEAD is %j", (value) => {
    const { dir, line } = stack();
    for (const refs of [[line("upper")], [line("feature"), line("upper")]]) {
      const { status, stderr } = pushRefs(dir, refs, undefined, { ...process.env, ALLOW_PUSH_AHEAD: value });
      expect(stderr).toBe(
        "pre-push: refs/heads/upper is ahead of HEAD, so the checks here don't read its newest commits. Check it out to run them, or set ALLOW_PUSH_AHEAD=1 to push it unchecked.\n",
      );
      expect(status).toBe(1);
      expect(checked(dir)).toBe(false);
    }
  });

  it("pushes the branch above when it is allowed, and says that its own commits had no check here", () => {
    const { dir, line } = stack();
    for (const refs of [[line("upper")], [line("feature"), line("upper")]]) {
      const { status, stderr } = pushRefs(dir, refs, undefined, ALLOW);
      expect(stderr).toBe(
        "pre-push: refs/heads/upper is ahead of HEAD, so the checks here don't read its newest commits. Check it out to run them.\n",
      );
      expect(status).toBe(0);
      expect(checked(dir)).toBe(true);
      rmSync(join(dir, "checked.txt"));
    }
  });

  it("looks for changes to files only when the push has the branch they are on", () => {
    const { dir, line } = stack();
    writeFileSync(join(dir, "file"), "two");
    const above = pushRefs(dir, [line("upper")], undefined, ALLOW);
    expect(above.stderr).toContain("the checks didn't run");
    expect(above.status).toBe(0);
    for (const refs of [[line("feature")], [line("upper"), line("feature")]]) {
      const res = pushRefs(dir, refs, undefined, ALLOW);
      expect(res.stderr).toContain("uncommitted changes");
      expect(res.status).toBe(1);
    }
    expect(checked(dir)).toBe(false);
  });

  it("reads the messages of the branch above too", () => {
    const { dir, line } = stack();
    git(dir, "switch", "-q", "upper");
    git(dir, "commit", "-q", "-n", "--allow-empty", "-m", "wip");
    git(dir, "switch", "-q", "feature");
    const res = pushRefs(dir, [line("upper")], undefined, ALLOW);
    expect(res.stderr).toContain("has a message commit-msg refuses");
    expect(res.status).toBe(1);
  });

  describe("a tag", () => {
    const tagLine = (dir: string, tag: string): string =>
      `refs/tags/${tag} ${git(dir, "rev-parse", `refs/tags/${tag}`)} refs/tags/${tag} ${NONE}`;

    it.each([
      ["with a message", ["-a", "-m", "release"]],
      ["without one", []],
    ])("%s passes for a commit that the remote has, whatever is checked out", (_, options) => {
      const { dir } = stack();
      git(dir, "remote", "add", "origin", "git@example.com:repo.git");
      git(dir, "update-ref", "refs/remotes/origin/main", "beside");
      git(dir, "update-ref", "refs/remotes/origin/feature", "feature");
      writeFileSync(join(dir, "file"), "two");
      for (const [index, target] of ["beside", "HEAD", "HEAD~1"].entries()) {
        const tag = `v${String(index + 1)}`;
        git(dir, "tag", ...options, tag, target);
        expect(pushRefs(dir, [tagLine(dir, tag)]), target).toStrictEqual({ status: 0, stderr: "" });
        expect(checked(dir), target).toBe(false);
      }
    });

    it("runs the checks for a commit of HEAD that the remote doesn't have", () => {
      const { dir } = stack();
      git(dir, "tag", "-a", "-m", "release", "v1", "feature");
      expect(pushRefs(dir, [tagLine(dir, "v1")])).toStrictEqual({ status: 0, stderr: "" });
      expect(checked(dir)).toBe(true);
    });

    it("is refused for new commits beside HEAD, and for what is no commit", () => {
      const { dir } = stack();
      git(dir, "tag", "v1", "beside");
      git(dir, "tag", "blob", "HEAD:file");
      expect(pushRefs(dir, [tagLine(dir, "v1")]).stderr).toContain("refs/tags/v1 is not in line with HEAD");
      const blob = pushRefs(dir, [tagLine(dir, "blob")]);
      expect(blob.stderr).toContain("refs/tags/blob names no commit");
      expect(blob.status).toBe(1);
    });
  });

  // Git starts the hook also when the remote has everything, and gives it no line.
  it("runs nothing for a push of nothing, also beside changes to files", () => {
    const { dir } = repo("fix: a");
    writeFileSync(join(dir, "file"), "");
    git(dir, "add", "file");
    expect(pushRefs(dir, [])).toStrictEqual({ status: 0, stderr: "" });
  });

  it("refuses staged and unstaged changes to tracked files", () => {
    const { dir, sha } = repo("feat: start");
    writeFileSync(join(dir, "file"), "one");
    git(dir, "add", "file");
    expect(prePush(dir, sha).stderr).toContain("uncommitted");
    git(dir, "commit", "-m", "feat: file");
    writeFileSync(join(dir, "file"), "two");
    expect(prePush(dir, sha).stderr).toContain("uncommitted");
  });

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
    expect(res.stderr).toContain(NO_VERIFY);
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

  it("passes a commit that takes a private term away, and refuses one that adds it, by any way", () => {
    const { dir } = repo("fix: a");
    const commit = (message: string): string => {
      git(dir, "add", "-A");
      git(dir, "commit", "-q", "-n", "--allow-empty", "-m", message);
      return prePush(dir, git(dir, "rev-parse", "HEAD")).stderr;
    };
    const pushed = (): string => git(dir, "update-ref", "refs/remotes/origin/feature", "HEAD");
    writeFileSync(join(dir, ".git", "info", "private-terms"), "acme-internal\n");
    writeFileSync(join(dir, "notes.txt"), "one\nacme-internal\ntwo\n   acme-internal\nthree\n");
    writeFileSync(join(dir, "acme-internal.txt"), "");
    expect(commit("docs: add notes")).toContain("matched a private term");
    pushed();
    // One term goes, and the other is beside it in the diff.
    writeFileSync(join(dir, "notes.txt"), "one\ntwo\n   acme-internal\nthree\n");
    rmSync(join(dir, "acme-internal.txt"));
    expect(commit("docs: remove a name")).toContain(NO_VERIFY);
    pushed();
    writeFileSync(join(dir, "acme-internal.md"), "");
    expect(commit("docs: add an empty file")).toContain("matched a private term");
    pushed();
    expect(commit("docs: name acme-internal")).toContain("matched a private term");
    pushed();
    git(dir, "config", "user.email", "me@acme-internal.example");
    expect(commit("docs: say nothing")).toContain("matched a private term");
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
    expect(prePush(dir, sha)).toStrictEqual({ status: 0, stderr: "" });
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
    expect(prePush(dir, sha).stderr).toContain(NO_VERIFY);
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
    ["not what it merged", "", NO_VERIFY],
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

  it("allows RFC 2606 example.ts.net and API paths like /v2/Users/42/ while still stopping real leaks", () => {
    const tailnet = ["box", "tail1234", "ts", "net"].join(".");
    const { dir } = repo("fix: a");
    writeFileSync(
      join(dir, "docs.md"),
      "Route /v2/Users/42/ and example host.example.ts.net host.example.ts.net are safe.\n",
    );
    git(dir, "add", "docs.md");
    git(dir, "commit", "-q", "-m", "docs: add safe examples");
    expect(prePush(dir, git(dir, "rev-parse", "HEAD")).stderr).not.toContain("workstation path");

    // A real tailnet on the same line as an example still fails.
    writeFileSync(join(dir, "docs.md"), `Compare host.example.ts.net with ${tailnet}.\n`);
    git(dir, "add", "docs.md");
    git(dir, "commit", "-q", "-m", "docs: add real tailnet");
    expect(prePush(dir, git(dir, "rev-parse", "HEAD")).stderr).toContain("workstation path");

    // file:///Users/... still fails too.
    const { dir: dir2 } = repo("fix: b");
    writeFileSync(join(dir2, "link.md"), `file://${ALICE}\n`);
    git(dir2, "add", "link.md");
    git(dir2, "commit", "-q", "-m", "docs: add file url");
    expect(prePush(dir2, git(dir2, "rev-parse", "HEAD")).stderr).toContain("workstation path");
  });
});

describe("pre-push to main", () => {
  /** A remote with no branch yet. */
  function newRemote(): string {
    const remote = mkdtempSync(join(tmpdir(), "remote-"));
    dirs.push(remote);
    git(remote, "init", "-q", "--bare");
    return remote;
  }

  /** Runs pre-push for a push that makes `branch` on the remote at `url`. */
  function pushNew(dir: string, sha: string, branch: string, url: string, none = NONE): Result {
    const refs = [`refs/heads/feature ${sha} refs/heads/${branch} ${none}`];
    return pushRefs(dir, refs, undefined, undefined, url);
  }

  // The second is what git writes in a repository with SHA-256: https://git-scm.com/docs/hash-function-transition
  it.each([NONE, "0".repeat(64)])("passes the first push of a new repository, where the remote has %s", (none) => {
    const { dir, sha: old } = repo("feat: start");
    // What an earlier remote of this name had says nothing about this one.
    git(dir, "update-ref", "refs/remotes/origin/main", old);
    git(dir, "commit", "-q", "--allow-empty", "-m", "feat: next");
    const sha = git(dir, "rev-parse", "HEAD");
    expect(pushNew(dir, sha, "main", newRemote(), none).stderr).toContain(NO_VERIFY);
  });

  it.each(["main", "master"])("reads the first commits of %s like any others", (branch) => {
    const { dir, sha } = repo("wip");
    expect(pushNew(dir, sha, branch, newRemote()).stderr).toContain(`commit ${sha.slice(0, 12)}`);
  });

  it.each([
    ["master", "main"],
    ["main", "master"],
    ["main", "trunk"],
  ])("refuses to make %s in a repository that has %s", (branch, existing) => {
    const { dir, sha } = repo("feat: start");
    const remote = newRemote();
    git(dir, "-c", "core.hooksPath=/dev/null", "push", "-q", remote, `feature:${existing}`);
    const stderr = `pre-push: refusing to push directly to refs/heads/${branch}\n`;
    expect(pushNew(dir, sha, branch, remote)).toStrictEqual({ status: 1, stderr });
  });

  it("refuses to make main when the remote doesn't say what it has", () => {
    const { dir, sha } = repo("feat: start");
    const res = pushNew(dir, sha, "main", join(dir, "gone"));
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("refusing to push directly to refs/heads/main");
  });

  it("makes the main of a new remote in a push of git itself, with another branch beside it", () => {
    const { dir } = repo("feat: start");
    writeFileSync(join(dir, "Makefile"), "verify:\n\t@true\n");
    const remote = newRemote();
    git(dir, "push", "-q", remote, "feature:main", "feature");
    expect(git(remote, "branch", "--format=%(refname:short)").split("\n")).toStrictEqual(["feature", "main"]);
  });

  it("refuses to change or delete the main that the remote has, also when it was never fetched", () => {
    const { dir, sha } = repo("feat: start");
    writeFileSync(join(dir, "Makefile"), "verify:\n\t@true\n");
    for (const ref of [`refs/heads/main ${sha}`, `(delete) ${NONE}`]) {
      const res = pushRefs(dir, [`${ref} refs/heads/main ${"1".repeat(40)}`]);
      expect(res).toStrictEqual({ status: 1, stderr: "pre-push: refusing to push directly to refs/heads/main\n" });
    }
  });
});

describe("what pre-push runs", () => {
  const deletion = `(delete) ${NONE} refs/heads/old ${"1".repeat(40)}`;

  it("runs make verify in a repository without a package.json", () => {
    const { dir, sha } = repo("feat: start");
    writeFileSync(join(dir, "Makefile"), "verify:\n\t@echo checked >checked.txt\n");
    expect(prePush(dir, sha)).toStrictEqual({ status: 0, stderr: "" });
    expect(readFileSync(join(dir, "checked.txt"), "utf8")).toBe("checked\n");
  });

  it("stops the push when make verify fails, or the Makefile has none", () => {
    const { dir, sha } = repo("feat: start");
    for (const makefile of ["verify:\n\t@false\n", "build:\n\t@true\n"]) {
      writeFileSync(join(dir, "Makefile"), makefile);
      expect(prePush(dir, sha).status).not.toBe(0);
    }
  });

  // To make, a target is a file: one that is there already is up to date, and make runs nothing for it.
  it("stops the push when something named verify keeps make from running the target", () => {
    const { dir, sha } = repo("feat: start");
    mkdirSync(join(dir, "verify"));
    for (const makefile of ["verify:\n\t@false\n", ".PHONY: build\nbuild:\n\t@true\n", ".PHONY: pre-verify\n"]) {
      writeFileSync(join(dir, "Makefile"), makefile);
      const res = prePush(dir, sha);
      expect(res.status, makefile).toBe(1);
      expect(res.stderr).toContain("add .PHONY: verify");
    }
  });

  it.each([".PHONY: verify\n", ".PHONY: build \\\n\tverify lint\n", ".PHONY: build\n.PHONY: verify\n"])(
    "runs make verify beside a folder of that name after %j",
    (phony) => {
      const { dir, sha } = repo("feat: start");
      mkdirSync(join(dir, "verify"));
      writeFileSync(join(dir, "Makefile"), `${phony}verify:\n\t@echo checked >checked.txt\n`);
      expect(prePush(dir, sha)).toStrictEqual({ status: 0, stderr: "" });
      expect(readFileSync(join(dir, "checked.txt"), "utf8")).toBe("checked\n");
    },
  );

  it("runs the package.json script, also beside a Makefile", () => {
    const { dir, sha } = repo("feat: start");
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({ scripts: { verify: "echo checked >checked.txt; exit 1 #" } }),
    );
    writeFileSync(join(dir, "Makefile"), "verify:\n\t@true\n");
    expect(prePush(dir, sha).status).toBe(1);
    expect(readFileSync(join(dir, "checked.txt"), "utf8")).toBe("checked\n");
  });

  it("stops the push when it finds nothing to run", () => {
    const { dir, sha } = repo("feat: start");
    const res = prePush(dir, sha);
    expect(res.status).toBe(1);
    expect(res.stderr).toContain(NO_VERIFY);
  });

  it("runs nothing when the push only deletes", () => {
    const { dir } = repo("feat: start");
    writeFileSync(join(dir, "Makefile"), "verify:\n\t@false\n");
    const inSha256 = `(delete) ${"0".repeat(64)} refs/heads/old ${"1".repeat(64)}`;
    for (const refs of [[deletion, deletion], [inSha256]]) {
      expect(pushRefs(dir, refs)).toStrictEqual({ status: 0, stderr: "" });
    }
  });

  it("checks a push that deletes one branch and changes another, in any order", () => {
    const { dir, sha } = repo("feat: start");
    const change = `refs/heads/feature ${sha} refs/heads/feature ${NONE}`;
    for (const refs of [
      [deletion, change],
      [change, deletion],
    ]) {
      expect(pushRefs(dir, refs).stderr, refs.join()).toContain(NO_VERIFY);
    }
  });
});

describe("commit-msg on main", () => {
  function commit(dir: string): Result {
    const res = spawnSync("git", ["commit", "-q", "--allow-empty", "-m", "feat: start"], {
      cwd: dir,
      encoding: "utf8",
    });

    return { status: res.status, stderr: res.stderr };
  }

  it.each(["main", "master"])("lets a new repository start on %s, and stops the next commit", (branch) => {
    const dir = newRepo(branch);
    expect(commit(dir)).toStrictEqual({ status: 0, stderr: "" });
    expect(commit(dir).stderr).toContain(`refusing to commit directly on ${branch}`);
  });

  it("refuses the first commit of an orphan main in a repository that has commits", () => {
    const { dir } = repo("feat: start");
    git(dir, "checkout", "-q", "--orphan", "main");
    expect(commit(dir).stderr).toContain("refusing to commit directly on main");
  });

  it("refuses it when the only commits are fetched ones", () => {
    const { dir } = repo("feat: start");
    git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
    git(dir, "checkout", "-q", "--orphan", "main");
    git(dir, "branch", "-q", "-D", "feature");
    expect(commit(dir).stderr).toContain("refusing to commit directly on main");
  });
});

describe("commit-msg", () => {
  function commitMsg(message: string): { readonly status: number | null; readonly stderr: string } {
    const { dir } = repo("fix: a");
    writeFileSync(join(dir, "MSG"), message);
    const res = spawnSync("sh", [join(dir, ".githooks", "commit-msg"), "MSG"], { cwd: dir, encoding: "utf8" });

    return { status: res.status, stderr: res.stderr };
  }

  // Every subject of the convention passes, also under the prefixes that `git commit --fixup` writes, and one that misses
  // a part of it doesn't. Each part stands beside each other one at least once.
  it("accepts each Conventional Commits subject, and refuses it without one of its parts", () => {
    const { dir } = repo("fix: a");
    const isAccepted = (subject: string): boolean => {
      writeFileSync(join(dir, "MSG"), `${subject}\n\nWhy it changed.\n`);
      return spawnSync("sh", [join(dir, ".githooks", "commit-msg"), "MSG"], { cwd: dir }).status === 0;
    };
    const prefixes = ["", "fixup! ", "squash! ", "amend! ", "fixup! fixup! "];
    const types = "feat fix docs style refactor perf test build ci chore revert".split(" ");
    const scopes = ["", "(api)", "(@acme/web)", "(api,web)", "(api, web)", "(ts/v2.0_x-y)"];
    for (const [index, type] of types.entries()) {
      const [prefix = "", scope = ""] = [prefixes[index % prefixes.length], scopes[index % scopes.length]];
      const start = `${prefix}${type}${scope}${index % 2 === 0 ? "" : "!"}`;
      expect(isAccepted(`${start}: say what it does`), start).toBe(true);
      // Each way to break it, twice or more. All of them for each type take seconds on a busy computer.
      const broken = [
        `${start} say`,
        `${start}:say`,
        `${start}: `,
        `${prefix}x${type}: say`,
        `${prefix}${type}(): say`,
      ];
      const one = broken[index % broken.length] ?? "";
      expect(isAccepted(one), one).toBe(false);
    }
  });

  it("refuses a line that says how the commit was made, however it starts", () => {
    const { dir } = repo("fix: a");
    const starts = [
      "Generated",
      "🤖 Generated",
      "Fully generated",
      "- Partly generated",
      "Auto-generated",
      "90% generated",
    ]
      .concat([
        "The code was generated",
        "This change is mostly generated",
        "Parts of this commit were generated",
        "This commit partly generated",
      ])
      .concat(["I checked it. Generated", "It works (generated"])
      .concat([
        "Tests generated",
        "These changes were generated",
        "Patch generated",
        "Docs and tests are generated",
        "List of changes generated",
      ])
      // What a product does, in front of how the commit was made.
      .concat(["It shows summaries generated with AI. Tests generated", "It shows more. Patch generated"]);
    const tools = ["Codex", "Claude Code", "[Claude Code](https://example.com)"];
    for (const [index, start] of starts.entries()) {
      const line = `${start} with ${tools[index % tools.length] ?? ""}`;
      writeFileSync(join(dir, "MSG"), `fix: a\n\n${line}\n`);
      const { status } = spawnSync("sh", [join(dir, ".githooks", "commit-msg"), "MSG"], { cwd: dir });
      expect(status, line).toBe(1);
    }
  });

  it.each([
    // What a product does, and no word about who wrote the commit.
    "feat(app): show summaries generated with AI",
    "feat: a summary\n\nIt shows summaries generated with AI.",
    "feat: new icons\n\nThe icons are generated with Gemini in the build.",
    "feat(app): label images that were generated with AI",
    "feat: captions\n\nEach caption is generated with Claude at runtime, and the page shows replies generated with Gemini.",
    "fix(hooks): refuse a line generated with Codex",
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
    "test: add tests generated with Claude Code",
    "fix: a\n\nTests generated with Claude Code",
    "fix: a\n\nThese changes were generated with Claude Code",
    "fix: a\n\nPatch generated with Codex",
    "fix: a\n\n🤖 Generated with Claude Code",
    "fix: a\n\n- This commit was generated with Codex",
    "fix: a\n\nGenerated-by: Codex",
    "Merge",
    'Revert "wip',
    "update stuff",
  ])("refuses %j", (message) => {
    expect(commitMsg(message).status).toBe(1);
  });
});
