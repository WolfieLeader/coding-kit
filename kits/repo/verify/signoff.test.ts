import { spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { GUARDED as GUARDED_BY_HOOK } from "../claude/hooks/git-restore.mts";
import { addressOf, CI_CHECK, contextOf, describeStatus, GUARDED, slugOf } from "./signoff.ts";

describe("contextOf", () => {
  it.each([
    [undefined, "signoff"],
    ["signoff", "signoff"],
    ["qa", "signoff/qa"],
    ["signoff/qa", "signoff/qa"],
    // So it can't pass for the check that CI posts.
    ["Verify", "signoff/Verify"],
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
    "../Verify",
    "signoff/../Verify",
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
  it("says who ran what", () => {
    expect(describeStatus("Test")).toBe("Test: local verify passed");
    expect(describeStatus("Test", "pnpm test:e2e")).toBe("Test: pnpm test:e2e passed");
    expect(describeStatus("Te\u001B[31mst\r\n\u0000", "a\tb")).toBe("Te [31mst: a b passed");
  });

  it("cuts a long name or command, so GitHub takes the description and it still says what passed", () => {
    expect(describeStatus("n".repeat(200))).toBe(`${"n".repeat(119)}: local verify passed`);
    const cut = `${"n".repeat(50)}: ${"c".repeat(80)}… passed`;
    expect(describeStatus("n".repeat(200), "c".repeat(200))).toBe(cut);
    expect(cut).toHaveLength(140);
  });
});

// An agent that pushes its branch would sign off its own work.
it("is not what the pre-push hook runs", () => {
  expect(readFileSync(join(import.meta.dirname, "../githooks/pre-push"), "utf8")).not.toMatch(/signoff/i);
});

// GitHub gives no check for a name in other letters, and then no branch below would ever count as passed.
it("looks for the check that the workflow templates post and wait for", () => {
  const template = (file: string): string =>
    readFileSync(join(import.meta.dirname, "../../github-actions/templates", file), "utf8");
  expect(/^jobs:\n {2}verify:\n {4}name: (.+)$/m.exec(template("verify.yml"))?.[1]).toBe(CI_CHECK);
  expect(template("promote-prod.yml")).toContain(`/check-runs?check_name=${CI_CHECK}&`);
});

describe("the files that decide whether a commit passes", () => {
  const isGuarded = (file: string): boolean => GUARDED.some((pattern) => pattern.test(file));

  // Each is copied alone, so neither can import the list. With two lists, one of them would let a change through.
  it("are the same for the script and for the hook", () => {
    expect(GUARDED_BY_HOOK.map(String)).toStrictEqual(GUARDED.map(String));
  });

  it.each(
    ["scripts/signoff.ts", "scripts/signoff.sh", "scripts/verify.ts", "scripts/check-diff-integrity.ts"]
      .concat(["scripts/check-unicode.ts", "scripts/suite-lock.ts", "scripts/code-shape.ts", "scripts/ratchet-diff.ts"])
      .concat(["scripts/verify-cli.ts", "scripts/file-size-exceptions.txt", "Makefile", "GNUmakefile"])
      .concat(["kits/repo/verify/signoff.ts", "kits/repo/verify/verify.ts", "kits/repo/verify/check-diff-integrity.ts"])
      .concat(["kits/repo/verify/code-shape.ts", ".github/scripts/verify.ts", ".github/scripts/check-skills.ts"])
      .concat([".claude/settings.json", ".claude/hooks/git-restore.mts", "kits/repo/claude/settings.json"])
      .concat(["kits/repo/claude/hooks/lib/a.mts", ".githooks/pre-push", "kits/repo/githooks/commit-msg"])
      .concat([".github/workflows/verify.yml", ".github/workflows/pr-verify-web.yaml", ".github/workflows/codeql.yml"])
      .concat([".github/workflows/kit.yml", "kits/github-actions/templates/verify.yml"])
      // A link in place of the folder, and a name that a disk without capital letters reads as the same.
      .concat([".githooks", ".claude/hooks", "Scripts/Signoff.ts"]),
  )("have %s among them", (file) => {
    expect(isGuarded(file)).toBe(true);
  });

  it.each(
    ["src/verify.ts", "web/scripts/signoff.ts", "scripts/seed.ts", "docs/signoff.md"]
      .concat([".claude/skills/a/SKILL.md", "kits/repo/README.md", ".githooks.md"])
      .concat(["package.json", "pnpm-workspace.yaml", "tests/verify.test.ts"]),
  )("don't have %s among them", (file) => {
    expect(isGuarded(file)).toBe(false);
  });
});

/**
 * Answers an endpoint with the file in `answers/` that has its name, with the whole query, and writes down each call.
 * Without an answer it fails, as `gh` does, and `GH_REPO` is the repository of `gh repo view`.
 */
const GH = `#!/bin/sh
here=\${0%/*}
printf '%s\\t' "$@" >>"$here/calls"
echo >>"$here/calls"
case "$1 $2" in
"api -X") key=post ;;
"api "*) key=$2 ;;
"repo "*) [ -z "$GH_REPO" ] || { echo "$GH_REPO"; exit; }; key=$1 ;;
*) key=$1 ;;
esac
[ -f "$here/answers/$key.json" ] || { echo "gh: no answer for $key" >&2; exit 1; }
cat "$here/answers/$key.json"
`;

/** Writes down the base, `CI`, and whether git's own variables came along, and ends as the test says. */
const VERIFY = `printf '%s|%s|%s' "$VERIFY_BASE" "$CI" "$GIT_DIR" > ../bin/verified; eval "$ON_VERIFY"; exit "\${VERIFY_EXIT:-0}"`;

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
  const commit = (file: string, content = file): string => {
    writeFileSync(join(dir, "work", file), content);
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
  const commitOf = (ref: string): string => `repos/acme/shop/commits/${git("rev-parse", ref)}`;
  /** What GitHub says about the commit that is checked out, and about the top of its base. */
  const openPulls = (
    pulls: readonly unknown[] = [pull("main")],
    more: Readonly<Record<string, unknown>> = {},
  ): void => {
    answer({ [`${commitOf("HEAD")}/pulls?per_page=100`]: pulls, ...more });
  };
  const pull = (base: string, head = git("rev-parse", "HEAD"), state = "open"): unknown => ({
    state,
    head: { sha: head },
    base: { ref: base },
  });
  /** The top of a branch as origin had it at the last fetch. */
  const topOf = (branch: string): string => git("rev-parse", `refs/remotes/origin/${branch}`);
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
  const attempt = (args: readonly string[] = [], extra: NodeJS.ProcessEnv = {}) => {
    const { status, stderr } = signoff(args, extra);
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
    openPulls();
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("posts the status of the commit after the checks passed", () => {
    const head = git("rev-parse", "HEAD");
    const { status, stdout, stderr } = signoff();
    expect({ status, stderr }).toStrictEqual({ status: 0, stderr: "" });
    expect(stdout).toContain(`ok: signoff on ${head.slice(0, 12)} of acme/shop`);
    expect(verified()).toBe(`${topOf("main")}|true|`);
    expect(posts()).toStrictEqual([
      ["api", "-X", "POST", `repos/acme/shop/statuses/${head}`]
        .concat(["-f", "state=success", "-f", "context=signoff"])
        .concat(["-f", "description=Test: local verify passed"]),
    ]);
  });

  it("posts another context with an address, from a folder below the root and for origin's repository", () => {
    git("remote", "set-url", "origin", "git@github.com:acme/shop.git");
    writeFileSync(join(dir, "bin/ssh"), '#!/bin/sh\nexec git-upload-pack "$(dirname "$0")/../origin.git"\n', {
      mode: 0o755,
    });
    git("config", "user.name", "n".repeat(200));
    mkdirSync(join(dir, "work/web"));
    const args = ["qa", "--url=https://example.com/1", "--commit=HEAD"];
    // Git gives a hook this variable, and it would lead the checks to another repository.
    const { status, stderr } = signoff(
      args,
      { GIT_DIR: join(dir, "nope"), GIT_SSH: join(dir, "bin/ssh"), SIGNOFF_REPO: "evil/repo", GH_REPO: "evil/repo" },
      "work/web",
    );
    expect({ status, stderr }).toStrictEqual({ status: 0, stderr: "" });
    expect(verified()).toBe(`${topOf("main")}|true|`);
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

  // `verify.ts` passes over a check whose tool isn't installed, unless `CI` is set.
  it("posts nothing when a check fails only in CI, as one without its tool does", () => {
    const { status } = signoff([], { ON_VERIFY: '[ -z "$CI" ] || exit 1' });
    expect({ status, posts: posts() }).toStrictEqual({ status: 1, posts: [] });
  });

  // No variable says which repository this is: neither one of ours, nor the one of `gh`.
  it.each(["SIGNOFF_REPO", "GH_REPO"])("takes the repository from origin, and not from %s", (name) => {
    expect(signoff([], { [name]: "evil/repo" })).toMatchObject({ status: 0, stderr: "" });
    expect(posts()[0]?.[3]).toBe(`repos/acme/shop/statuses/${git("rev-parse", "HEAD")}`);
  });

  it("gives the checks no variable that makes them read less", () => {
    const overrides = { SKIP_VERIFY: "1", SKIP_HISTORY_CHECK: "1", TURBO_SCM_BASE: "HEAD", TURBO_SCM_HEAD: "HEAD~1" };
    const more = { VERIFY_BASE: "HEAD", VERIFY_TLA_BASE: "HEAD", CI: "0", KEPT: "yes" };
    expect(signoff([], { ...overrides, ...more, ON_VERIFY: "env > ../bin/env" }).status).toBe(0);
    const given = readFileSync(join(dir, "bin/env"), "utf8").split("\n");
    expect(given.filter((line) => /^(?:CI|KEPT|SKIP_|TURBO_|VERIFY_)/.test(line)).toSorted()).toStrictEqual([
      "CI=true",
      "KEPT=yes",
      `VERIFY_BASE=${topOf("main")}`,
    ]);
  });

  it("compares with the newest commit of the base, also when only origin knows it", () => {
    git("switch", "-q", "main");
    const top = commit("new.ts");
    git("push", "-q", join(dir, "origin.git"), "main");
    git("switch", "-q", "feat/a");
    expect(topOf("main")).not.toBe(top);
    expect(signoff().status).toBe(0);
    expect(verified()).toBe(`${top}|true|`);
  });

  it.each(["main", "master", "production", "trunk"])("signs off no commit on the branch %s", (branch) => {
    if (branch !== "main") git("switch", "-q", "-c", branch);
    else git("switch", "-q", "main");
    git("push", "-q", "origin", branch);
    openPulls([pull("release/1")], { "repos/acme/shop": branch === "trunk" ? "trunk" : "main" });
    expect(attempt()).toStrictEqual(refusal(`${branch} is a branch that others build on`));
  });

  it("signs off no commit that the default branch has, and one of a pull request without its branch", () => {
    git("switch", "-q", "--detach", "main");
    openPulls([pull("release/1")]);
    expect(attempt()).toStrictEqual(refusal("is on origin/main already"));
    git("switch", "-q", "--detach", "feat/a");
    expect(signoff().status).toBe(0);
  });

  // Without one, nothing says what this merges into, and so what the checks have to read.
  it("needs an open pull request that ends at HEAD", () => {
    for (const pulls of [[], [pull("main", "0".repeat(40))], [pull("main", undefined, "closed")]]) {
      openPulls(pulls);
      expect(attempt()).toStrictEqual(refusal("no open pull request ends at"));
    }
  });

  describe("when the branch changes what decides whether it passes", () => {
    const write = (file: string, text: string): void => {
      mkdirSync(dirname(join(dir, "work", file)), { recursive: true });
      writeFileSync(join(dir, "work", file), text);
    };
    const publish = (branch = "feat/a"): void => {
      git("add", "-A");
      git("commit", "-q", "-m", "feat: change");
      git("push", "-q", "origin", branch);
      openPulls();
    };
    /** Puts the files on `main`, and a commit on top of them in `feat/c`. */
    const onMain = (files: Readonly<Record<string, string>>): void => {
      git("switch", "-q", "main");
      for (const [file, text] of Object.entries(files)) write(file, text);
      git("add", "-A");
      git("commit", "-q", "-m", "chore: files");
      git("push", "-q", "origin", "main");
      git("switch", "-q", "-c", "feat/c");
      commit("c.ts");
      git("push", "-q", "origin", "feat/c");
      openPulls();
    };
    const packageJson = (scripts: Readonly<Record<string, string>>, more = {}): string =>
      JSON.stringify({ scripts: { verify: VERIFY, ...scripts }, ...more });

    it("refuses, names the files, and takes the word of a person", () => {
      write("scripts/signoff.ts", "");
      write(".claude/hooks/a.mts", "");
      // A terminal would obey this name.
      write("scripts/verify.\u001B[2K", "");
      write("docs/a.md", "");
      publish();
      const { stderr, ...rest } = attempt();
      expect(rest).toStrictEqual({ status: 2, verified: undefined, posts: [] });
      expect(stderr).toContain("passes: .claude/hooks/a.mts, scripts/signoff.ts, scripts/verify. [2K.");
      expect(stderr).toContain("--allow-verifier-change");
      expect(signoff(["--allow-verifier-change"])).toMatchObject({ status: 0, stderr: "" });
      expect(posts()).toHaveLength(1);
    });

    it("sees one that it deletes, or gives another name", () => {
      onMain({ "scripts/verify.ts": "a\nb\nc\nd\n" });
      expect(signoff().status).toBe(0);
      rmSync(join(dir, "bin/verified"));
      rmSync(join(dir, "bin/calls"));
      // With a rename, git names only the new file unless it is told not to.
      git("mv", "scripts/verify.ts", "scripts/old.ts");
      publish("feat/c");
      expect(attempt()).toStrictEqual(refusal("scripts/verify.ts"));
    });

    it.each(["signoff", "presignoff", "postsignoff", "verify"])("sees another script %s in package.json", (name) => {
      write("package.json", packageJson({ [name]: "true" }));
      publish();
      expect(attempt()).toStrictEqual(refusal("package.json"));
    });

    it("lets any other change of package.json pass", () => {
      write("package.json", packageJson({ build: "tsc" }, { devDependencies: { vite: "9.0.0" } }));
      publish();
      expect(signoff()).toMatchObject({ status: 0, stderr: "" });
    });

    it("counts only the branch itself, and not what main changed since", () => {
      git("switch", "-q", "main");
      write("scripts/verify.ts", "");
      git("add", "-A");
      git("commit", "-q", "-m", "chore: verify");
      git("push", "-q", "origin", "main");
      git("switch", "-q", "feat/a");
      expect(signoff().status).toBe(0);
    });

    // For git such a file is as HEAD has it, whatever is in it.
    it.each(["--assume-unchanged", "--skip-worktree"])("refuses a file that git was told to pass over: %s", (flag) => {
      git("update-index", flag, "a.ts");
      writeFileSync(join(dir, "work/a.ts"), "changed");
      expect(attempt()).toStrictEqual(refusal("files that git was told to pass over: a.ts"));
    });
  });

  it.each([
    ["changes a file", "echo fixed > a.ts", "uncommitted changes"],
    ["leaves a file behind", "echo made > new.ts", "files that git doesn't know: new.ts"],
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

  it("refuses files that git doesn't know, which the checks may read, until they are ignored", () => {
    writeFileSync(join(dir, "work/new.ts"), "");
    // Whoever hides them from `git status` still has them.
    git("config", "status.showUntrackedFiles", "no");
    expect(attempt()).toStrictEqual(refusal("files that git doesn't know: new.ts"));
    expect(attempt()).toStrictEqual(refusal(".git/info/exclude"));
    writeFileSync(join(dir, "work/.git/info/exclude"), "new.ts\n");
    expect(signoff()).toMatchObject({ status: 0, stderr: "" });
  });

  it("says what to do when git has no name for who signs off", () => {
    git("config", "--unset", "user.name");
    expect(attempt()).toStrictEqual(refusal("git config user.name is not set; set it before signing off"));
  });

  it("refuses a commit that isn't pushed, and finds one that only origin knows about", () => {
    const head = commit("c.ts");
    openPulls();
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
    [["../Verify"], "is no name for a status"],
    [["--url=javascript:alert(1)"], "--url takes an http or https address"],
    [["qa", "e2e"], "one context"],
    [["--force"], "--force"],
    [["--verify="], "--verify names no program"],
    // Without a shell, `&&` is an argument of the first program, and the second one never runs.
    [["--verify=pnpm lint && pnpm test"], "runs without a shell"],
    // A shell reads two commands here, and one program would get both lines as its arguments.
    [["--verify", "lint\ntests"], "control characters"],
    [["--verify", "lint\r\n"], "control characters"],
    [["--verify", "lint\u001B[2K"], "control characters"],
    [["--verify", "lint\ttests"], "control characters"],
  ])("refuses %j", (args, says) => {
    expect(attempt(args)).toStrictEqual(refusal(says));
  });

  it("runs another command, and says when it isn't there", () => {
    expect(signoff(["--verify=node  --run verify "]).status).toBe(0);
    expect(verified()).toBe(`${topOf("main")}|true|`);
    expect(posts()[0]?.at(-1)).toBe("description=Test: node --run verify passed");
    const { status, stderr } = signoff(["--verify=no-such-program"]);
    expect({ status, posts: posts().length }).toStrictEqual({ status: 2, posts: 1 });
    expect(stderr).toContain("no-such-program");
  });

  it("runs make verify without a package.json, and needs something to run", () => {
    git("rm", "-q", "package.json");
    git("commit", "-q", "-m", "build: no package");
    git("push", "-q", "origin", "feat/a");
    openPulls();
    const args = ["--allow-verifier-change"];
    expect(attempt(args)).toStrictEqual(refusal("neither package.json nor Makefile"));

    writeFileSync(join(dir, "work/Makefile"), "verify:\n\t@printf '%s' made > ../bin/verified\n");
    commit("Makefile.md");
    git("add", "Makefile");
    git("commit", "-q", "-m", "build: make");
    git("push", "-q", "origin", "feat/a");
    openPulls();
    expect(signoff(args).status).toBe(0);
    expect(verified()).toBe("made");

    // `make` calls a file of that name up to date, runs nothing and ends with 0.
    rmSync(join(dir, "bin/verified"));
    rmSync(join(dir, "bin/calls"));
    commit("verify");
    git("push", "-q", "origin", "feat/a");
    openPulls();
    expect(attempt(args)).toStrictEqual(refusal(".PHONY: verify"));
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
      const base = commitOf("HEAD");
      git("switch", "-q", "-c", "feat/b");
      commit("c.ts");
      git("push", "-q", "origin", "feat/b");
      openPulls([pull("feat/a")], {
        [`${base}/status?per_page=100`]: status,
        [`${base}/check-runs?check_name=Verify&per_page=100`]: { check_runs: runs },
      });
    };

    it.each([
      ["signoff", success("signoff"), []],
      ["a status of CI", success("Verify"), []],
      ["a check of CI", { statuses: [] }, [{ name: "Verify", conclusion: "success" }]],
    ])("compares with the branch below when that one has %s", (_, status, runs) => {
      stack(status, runs);
      expect(signoff()).toMatchObject({ status: 0, stderr: "" });
      expect(verified()).toBe(`${topOf("feat/a")}|true|`);
      expect(posts()).toHaveLength(1);
    });

    it("counts what the branch below changes as its own, which a person signed off there", () => {
      mkdirSync(join(dir, "work/scripts"));
      commit("scripts/verify.ts");
      git("push", "-q", "origin", "feat/a");
      stack(success("signoff"));
      expect(signoff()).toMatchObject({ status: 0, stderr: "" });
    });

    it("reads the branch of origin, and not a local one that is named like it", () => {
      stack({ statuses: [] });
      // For git, `origin/feat/a` is now this one, and it is signed off.
      git("branch", "origin/feat/a", "main");
      answer({ [`${commitOf("main")}/status?per_page=100`]: success("signoff") });
      expect(attempt()).toStrictEqual(refusal("origin/feat/a is not signed off"));
      const base = topOf("feat/a");
      answer({ [`repos/acme/shop/commits/${base}/status?per_page=100`]: success("signoff") });
      expect(signoff().status).toBe(0);
      expect(verified()).toBe(`${base}|true|`);
    });

    it.each([
      ["no status", { statuses: [] }, []],
      ["one that failed", success("signoff", "failure"), []],
      ["one that waits", success("Verify", "pending"), []],
      ["one of another name", success("signoff/qa"), []],
      ["a check that failed", { statuses: [] }, [{ name: "Verify", conclusion: "failure" }]],
      ["a check that runs", { statuses: [] }, [{ name: "Verify", conclusion: null }]],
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
      expect(verified()).toBe(`${topOf("main")}|true|`);
    });

    it("compares with main when two pull requests have the commit on top", () => {
      openPulls([pull("main"), pull("feat/x")]);
      expect(signoff().status).toBe(0);
      expect(verified()).toBe(`${topOf("main")}|true|`);
    });

    it("refuses pnpm-workspace.yaml nodeOptions or scriptShell edits unless --allow-verifier-change is passed", () => {
      commit("pnpm-workspace.yaml", 'nodeOptions: "--import ./p.mjs"\n');
      git("push", "-q", "origin", "HEAD");
      openPulls([pull("main")]);
      expect(attempt()).toStrictEqual(refusal("pnpm-workspace.yaml (nodeOptions or scriptShell)"));
      expect(signoff(["--allow-verifier-change"]).status).toBe(0);
    });

    it("allows routine pnpm-workspace.yaml edits that leave nodeOptions and scriptShell alone", () => {
      commit("pnpm-workspace.yaml", "minimumReleaseAge: 1440\n");
      git("push", "-q", "origin", "HEAD");
      openPulls([pull("main")]);
      expect(signoff().status).toBe(0);
    });
  });
});
