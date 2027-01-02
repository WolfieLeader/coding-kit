import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { addressOf, contextOf, describeStatus, slugOf } from "./signoff.ts";

describe("contextOf", () => {
  it.each([
    [undefined, "signoff"],
    ["signoff", "signoff"],
    ["qa", "signoff/qa"],
    ["signoff/qa", "signoff/qa"],
    // So it can't pass for the check that CI posts.
    ["verified", "signoff/verified"],
    ["web/e2e", "signoff/web/e2e"],
  ])("reads %j as %s", (name, context) => {
    expect(contextOf(name)).toBe(context);
  });

  // An empty one is what an unset variable gives, and it asked for another status than `signoff`.
  it.each([
    "",
    " ",
    "q a",
    "qa\n",
    "qa\u0000",
    "\u001B[31mqa",
    "../verified",
    "signoff/../verified",
    "signoff/",
    "/qa",
    "-f",
  ])("refuses %j", (name) => {
    expect(() => contextOf(name)).toThrow("is no name for a status");
  });
});

describe("addressOf", () => {
  it.each(["https://example.com/runs/1?a=b#c", "http://localhost:3000/report"])("takes %s", (url) => {
    expect(addressOf(url)).toBe(url);
  });

  it.each([
    "javascript:alert(1)",
    "file:///etc/passwd",
    "data:text/html,x",
    "example.com/runs/1",
    "https://",
    "",
    "https://me:token@example.com/",
    "https://token@example.com/",
  ])("refuses %j", (url) => {
    expect(() => addressOf(url)).toThrow("--url takes an http or https address");
  });
});

describe("slugOf", () => {
  it.each([
    "https://github.com/acme/web.shop.git",
    "https://github.com/acme/web.shop",
    "https://github.com/acme/web.shop/",
    "https://x-access-token:secret@github.com/acme/web.shop.git",
    "git@github.com:acme/web.shop.git",
    "git@github.com:acme/web.shop",
    "ssh://git@github.com/acme/web.shop.git",
    "ssh://git@github.com/acme/web.shop",
  ])("finds the repository in %s", (url) => {
    expect(slugOf(url)).toBe("acme/web.shop");
  });

  it.each([
    "https://github.com.example.com/acme/shop.git",
    "https://example.com/x@github.com/acme/shop",
    "git@example.com:acme/shop.git",
    "https://github.com/acme",
    "https://github.com/acme/shop/tree/main",
    "../origin.git",
  ])("leaves %s to gh", (url) => {
    expect(slugOf(url)).toBeUndefined();
  });
});

describe("describeStatus", () => {
  it("cuts a long name, so GitHub takes the description and it still says what passed", () => {
    expect(describeStatus("Test")).toBe("Test: local verify passed");
    expect(describeStatus("n".repeat(200))).toBe(`${"n".repeat(119)}: local verify passed`);
    expect(describeStatus("n".repeat(200))).toHaveLength(140);
  });
});

// An agent that pushes its branch would sign off its own work.
it("is not what the pre-push hook runs", () => {
  expect(readFileSync(join(import.meta.dirname, "../githooks/pre-push"), "utf8")).not.toMatch(/signoff/i);
});

/**
 * Answers an endpoint with the file in `answers/` that has its name, and writes down each call. Without an answer it
 * fails, as `gh` does.
 */
const GH = `#!/bin/sh
here=\${0%/*}
printf '%s\\t' "$@" >>"$here/calls"
echo >>"$here/calls"
case "$1 $2" in
"api -X") key=post ;;
"api "*) key=\${2%%\\?*} ;;
*) key=$1 ;;
esac
[ -f "$here/answers/$key.json" ] || { echo "gh: no answer for $key" >&2; exit 1; }
cat "$here/answers/$key.json"
`;

/** Writes down the base, and whether git's own variables came along, and ends as the test says. */
const VERIFY = `printf '%s|%s' "$VERIFY_BASE" "$GIT_DIR" > ../bin/verified; eval "$ON_VERIFY"; exit "\${VERIFY_EXIT:-0}"`;

describe("signoff", () => {
  let template = "";
  let dir = "";
  const { PATH } = process.env;
  const env = (extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
    PATH: [join(dir, "bin"), PATH].join(delimiter),
    HOME: dir,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
    ...extra,
  });
  const git = (...args: readonly string[]): string => {
    const res = spawnSync("git", args, { cwd: join(dir, "work"), encoding: "utf8", env: env() });
    expect({ args, status: res.status, stderr: res.status === 0 ? "" : res.stderr }).toStrictEqual({
      args,
      status: 0,
      stderr: "",
    });
    return res.stdout.trim();
  };
  const commit = (file: string): string => {
    writeFileSync(join(dir, "work", file), file);
    git("add", file);
    git("commit", "-q", "-m", `feat: ${file}`);
    return git("rev-parse", "HEAD");
  };
  const answer = (answers: Readonly<Record<string, unknown>>): void => {
    for (const [name, data] of Object.entries({ repo: "acme/shop", "repos/acme/shop": "main", post: {}, ...answers })) {
      const file = join(dir, "bin/answers", `${name}.json`);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, typeof data === "string" ? data : JSON.stringify(data));
    }
  };
  /** What GitHub says about the commit that is checked out, and about the top of its base. */
  const openPulls = (pulls: readonly unknown[], more: Readonly<Record<string, unknown>> = {}): void => {
    answer({ [`repos/acme/shop/commits/${git("rev-parse", "HEAD")}/pulls`]: pulls, ...more });
  };
  const pull = (base: string, head = git("rev-parse", "HEAD"), state = "open"): unknown => ({
    state,
    head: { sha: head },
    base: { ref: base },
  });
  const signoff = (args: readonly string[] = [], extra: NodeJS.ProcessEnv = {}, folder = "work") => {
    const script = join(import.meta.dirname, "signoff.ts");
    const options = { cwd: join(dir, folder), encoding: "utf8", env: env(extra) } as const;
    const { status, stdout, stderr } = spawnSync(process.execPath, [script, ...args], options);
    return { status, stdout, stderr };
  };
  const calls = (): readonly (readonly string[])[] => {
    const log = join(dir, "bin/calls");
    if (!existsSync(log)) return [];
    return readFileSync(log, "utf8")
      .split("\t\n")
      .filter(Boolean)
      .map((line) => line.split("\t"));
  };
  const posts = (): readonly (readonly string[])[] => calls().filter((args) => args.includes("POST"));
  const verified = (): string | undefined => {
    const file = join(dir, "bin/verified");
    return existsSync(file) ? readFileSync(file, "utf8") : undefined;
  };
  /** What a signoff that refuses says, runs and posts. */
  const attempt = (args: readonly string[] = []) => {
    const { status, stderr } = signoff(args);
    return { status, stderr, verified: verified(), posts: posts() };
  };
  const refusal = (says: string): unknown => {
    const stderr: unknown = expect.stringContaining(says);
    return { status: 2, stderr, verified: undefined, posts: [] };
  };

  // A repository with a pushed branch `feat/a`, made once and copied for each test.
  beforeAll(() => {
    template = mkdtempSync(join(tmpdir(), "signoff-test-"));
    dir = join(template, "repo");
    for (const folder of ["work", "bin"]) mkdirSync(join(dir, folder), { recursive: true });
    writeFileSync(join(dir, "bin/gh"), GH);
    chmodSync(join(dir, "bin/gh"), 0o755);
    git("init", "-q", "--bare", "-b", "main", "../origin.git");
    git("init", "-q", "-b", "main");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.com");
    git("remote", "add", "origin", "../origin.git");
    writeFileSync(join(dir, "work/package.json"), JSON.stringify({ scripts: { verify: VERIFY } }));
    git("add", "package.json");
    commit("a.ts");
    git("push", "-q", "origin", "main");
    git("switch", "-q", "-c", "feat/a");
    commit("b.ts");
    git("push", "-q", "origin", "feat/a");
  });
  afterAll(() => {
    rmSync(template, { recursive: true, force: true });
  });
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "signoff-test-"));
    cpSync(join(template, "repo"), dir, { recursive: true });
    openPulls([]);
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("posts the status of the commit after the checks passed", () => {
    const head = git("rev-parse", "HEAD");
    const { status, stdout, stderr } = signoff();
    expect({ status, stderr }).toStrictEqual({ status: 0, stderr: "" });
    expect(stdout).toContain(`ok: signoff on ${head.slice(0, 12)} of acme/shop`);
    expect(verified()).toBe("origin/main|");
    expect(posts()).toStrictEqual([
      ["api", "-X", "POST", `repos/acme/shop/statuses/${head}`]
        .concat(["-f", "state=success", "-f", "context=signoff"])
        .concat(["-f", "description=Test: local verify passed"]),
    ]);
  });

  it("posts another context with an address, from a folder below the root and for origin's repository", () => {
    git("remote", "set-url", "origin", "git@github.com:acme/shop.git");
    git("config", "user.name", "n".repeat(200));
    mkdirSync(join(dir, "work/web"));
    const args = ["qa", "--url=https://example.com/1", "--commit=HEAD"];
    // Git gives a hook this variable, and it would lead the checks to another repository.
    const { status, stderr } = signoff(args, { GIT_DIR: join(dir, "nope") }, "work/web");
    expect({ status, stderr }).toStrictEqual({ status: 0, stderr: "" });
    expect(verified()).toBe("origin/main|");
    expect(calls().some(([program]) => program === "repo")).toBe(false);
    expect(posts().map((post) => post.slice(4))).toStrictEqual([
      ["-f", "state=success", "-f", "context=signoff/qa"]
        .concat(["-f", `description=${"n".repeat(119)}: local verify passed`])
        .concat(["-f", "target_url=https://example.com/1"]),
    ]);
  });

  it("posts nothing when the checks fail", () => {
    const { status, stderr } = signoff([], { VERIFY_EXIT: "3" });
    expect({ status, posts: posts() }).toStrictEqual({ status: 1, posts: [] });
    expect(stderr).toContain("the checks failed");
  });

  it.each([
    ["changes a file", "echo fixed > a.ts", "uncommitted changes"],
    ["makes a commit", "git commit -q --allow-empty -m x", "HEAD moved"],
  ])("posts nothing when the run %s, since that is not what passed", (_, run, says) => {
    const { status, stderr } = signoff([], { ON_VERIFY: run });
    expect({ status, posts: posts() }).toStrictEqual({ status: 2, posts: [] });
    expect(stderr).toContain(says);
  });

  it("refuses changes that aren't committed, staged or not", () => {
    writeFileSync(join(dir, "work/a.ts"), "changed");
    expect(attempt()).toStrictEqual(refusal("uncommitted changes"));
    git("add", "a.ts");
    expect(attempt()).toStrictEqual(refusal("uncommitted changes"));
    // The file is as HEAD has it, and the next commit would not be.
    writeFileSync(join(dir, "work/a.ts"), "a.ts");
    expect(attempt()).toStrictEqual(refusal("uncommitted changes"));
  });

  it("names the files that git doesn't know, which the checks may read", () => {
    writeFileSync(join(dir, "work/new.ts"), "");
    const { status, stderr } = signoff();
    expect(status).toBe(0);
    expect(stderr).toContain("warning: not in this commit, and the checks may read it: new.ts");
  });

  it("refuses a commit that isn't pushed, and finds one that only origin knows about", () => {
    const head = commit("c.ts");
    openPulls([]);
    expect(attempt()).toStrictEqual(refusal(`${head.slice(0, 12)} is not on origin: push it first`));
    // Pushed from another clone, so this one has to fetch to see it. By the address of `origin`, git would write it down.
    git("push", "-q", join(dir, "origin.git"), "HEAD:refs/heads/feat/c");
    expect(git("branch", "-r", "--contains", head)).toBe("");
    expect(signoff().status).toBe(0);
    expect(posts()).toHaveLength(1);
  });

  it.each([
    [["--commit=HEAD~1"], "is not HEAD"],
    [["--commit=nope"], "nope"],
    [["--commit=--all"], "--all"],
    [["../verified"], "is no name for a status"],
    [["--url=javascript:alert(1)"], "--url takes an http or https address"],
    [["qa", "e2e"], "one context"],
    [["--force"], "--force"],
    [["--verify="], "--verify names no program"],
    // Without a shell, `&&` is an argument of the first program, and the second one never runs.
    [["--verify=pnpm lint && pnpm test"], "runs without a shell"],
  ])("refuses %j", (args, says) => {
    expect(attempt(args)).toStrictEqual(refusal(says));
  });

  it("runs another command, and says when it isn't there", () => {
    expect(signoff(["--verify=node --run verify"]).status).toBe(0);
    expect(verified()).toBe("origin/main|");
    const { status, stderr } = signoff(["--verify=no-such-program"]);
    expect({ status, posts: posts().length }).toStrictEqual({ status: 2, posts: 1 });
    expect(stderr).toContain("no-such-program");
  });

  it("runs make verify without a package.json, and needs something to run", () => {
    git("rm", "-q", "package.json");
    git("commit", "-q", "-m", "build: no package");
    git("push", "-q", "origin", "feat/a");
    openPulls([]);
    expect(attempt()).toStrictEqual(refusal("neither package.json nor Makefile"));

    writeFileSync(join(dir, "work/Makefile"), "verify:\n\t@printf '%s' made > ../bin/verified\n");
    commit("Makefile.md");
    git("add", "Makefile");
    git("commit", "-q", "-m", "build: make");
    git("push", "-q", "origin", "feat/a");
    openPulls([]);
    expect(signoff().status).toBe(0);
    expect(verified()).toBe("made");

    // `make` calls a file of that name up to date, runs nothing and ends with 0.
    rmSync(join(dir, "bin/verified"));
    rmSync(join(dir, "bin/calls"));
    commit("verify");
    git("push", "-q", "origin", "feat/a");
    openPulls([]);
    expect(attempt()).toStrictEqual(refusal(".PHONY: verify"));
  });

  it("prints how to use it", () => {
    for (const option of ["--help", "-h"]) {
      const { status, stdout } = signoff([option]);
      expect(status).toBe(0);
      expect(stdout).toMatch(/^usage: node scripts\/signoff\.ts \[context\] /);
    }
    expect(calls()).toStrictEqual([]);
  });

  describe("in a stack", () => {
    const success = (context: string, state = "success"): unknown => ({ statuses: [{ context, state }] });
    /** Checks out a branch on top of `feat/a`, whose commit has these answers. */
    const stack = (status: unknown, runs: readonly unknown[] = []): void => {
      const base = git("rev-parse", "HEAD");
      git("switch", "-q", "-c", "feat/b");
      commit("c.ts");
      git("push", "-q", "origin", "feat/b");
      openPulls([pull("feat/a")], {
        [`repos/acme/shop/commits/${base}/status`]: status,
        [`repos/acme/shop/commits/${base}/check-runs`]: { check_runs: runs },
      });
    };

    it.each([
      ["signoff", success("signoff"), []],
      ["a status of CI", success("verified"), []],
      ["a check of CI", { statuses: [] }, [{ name: "verified", conclusion: "success" }]],
    ])("compares with the branch below when that one has %s", (_, status, runs) => {
      stack(status, runs);
      expect(signoff()).toMatchObject({ status: 0, stderr: "" });
      expect(verified()).toBe("origin/feat/a|");
      expect(posts()).toHaveLength(1);
    });

    it.each([
      ["no status", { statuses: [] }, []],
      ["one that failed", success("signoff", "failure"), []],
      ["one that waits", success("verified", "pending"), []],
      ["one of another name", success("signoff/qa"), []],
      ["a check that failed", { statuses: [] }, [{ name: "verified", conclusion: "failure" }]],
      ["a check that runs", { statuses: [] }, [{ name: "verified", conclusion: null }]],
    ])("refuses when the branch below has %s", (_, status, runs) => {
      stack(status, runs);
      expect(attempt()).toStrictEqual(refusal("origin/feat/a is not signed off"));
    });

    it("refuses when the branch below moved on, also when only origin knows", () => {
      stack(success("signoff"));
      git("switch", "-q", "feat/a");
      commit("d.ts");
      git("push", "-q", join(dir, "origin.git"), "feat/a");
      git("switch", "-q", "feat/b");
      expect(attempt()).toStrictEqual(refusal("origin/feat/a has commits that HEAD doesn't"));
    });

    // GitHub lists each pull request that holds the commit, and the ones above it in a stack hold it too.
    it("compares with main for any other pull request that holds the commit", () => {
      const other = "0".repeat(40);
      openPulls([pull("main"), pull("feat/a", other), pull("feat/x", undefined, "closed")]);
      expect(signoff().status).toBe(0);
      expect(verified()).toBe("origin/main|");
    });

    it("compares with main when two pull requests have the commit on top", () => {
      openPulls([pull("main"), pull("feat/x")]);
      expect(signoff().status).toBe(0);
      expect(verified()).toBe("origin/main|");
    });
  });
});
