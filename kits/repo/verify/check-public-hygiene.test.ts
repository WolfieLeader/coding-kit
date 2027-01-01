import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { beforeEach, describe, expect, it } from "vitest";

import { auditPublicHygiene } from "./check-public-hygiene.ts";

// Each example is put together here, so that the check can read this file too.
const unix = (...parts: readonly string[]): string => `/${parts.join("/")}`;
const windows = (slash: string, ...parts: readonly string[]): string => ["C:", ...parts].join(slash);
const tailnet = (...labels: readonly string[]): string => [...labels, "ts", "net"].join(".");
const session = (id: string): string => `ses_${id}`;

const COMPUTER = "a path on someone's computer";
const TAILNET = "a host of a Tailscale network";
const SESSION = "an agent's session ID";
const HANDOFF = "an agent's handoff note";

/** What `git diff --unified=0` prints for lines that are added to a file from `start` on. */
const adds = (file: string, start: number, ...lines: readonly string[]): string =>
  [
    `diff --git a/${file} b/${file}`,
    "index 1111111..2222222 100644",
    `--- a/${file}`,
    `+++ b/${file}`,
    `@@ -${String(start - 1)},0 +${String(start)},${String(lines.length)} @@`,
    ...lines.map((line) => `+${line}`),
    "",
  ].join("\n");

const whats = (line: string): string[] => auditPublicHygiene(adds("src/a.ts", 1, line)).map(({ what }) => what);

describe("auditPublicHygiene", () => {
  it.each([
    ["a home folder on a Mac", `open ${unix("Users", "alice", "dev/app")}`, COMPUTER],
    ["a file URL", `file://${unix("Users", "alice", "a.html")}`, COMPUTER],
    ["a Mac's temporary folder", unix("private", "var", "folders/ab/x"), COMPUTER],
    ["a Mac's other temporary folder", unix("private", "tmp", "run.log"), COMPUTER],
    ["a home folder on Windows", windows("\\", "Users", "alice", "app"), COMPUTER],
    ["the same in a string", windows("\\\\", "Users", "Alice Smith", "app"), COMPUTER],
    ["the same with slashes", windows("/", "Users", "alice", "app"), COMPUTER],
    ["the same from Linux", unix("mnt", "c", "Users", "alice", "app"), COMPUTER],
    ["the home folder alone, in a variable", `HOME=${unix("Users", "alice")}`, COMPUTER],
    ["the same with a longer name", `export PROJECT_ROOT="${unix("Users", "alice")}"`, COMPUTER],
    ["the same in JSON", `{"cwd": "${unix("Users", "alice")}"}`, COMPUTER],
    ["the same in a transcript", `{\\"cwd\\":\\"${unix("Users", "alice")}\\"}`, COMPUTER],
    ["the same in an option", `tool --cwd ${unix("Users", "alice")} run`, COMPUTER],
    ["the same after a command", `cd ${unix("Users", "alice")} && make`, COMPUTER],
    ["the same on Windows", `"cwd": "${windows("\\\\", "Users", "alice")}"`, COMPUTER],
    ["the same on Windows, with slashes", `HOME=${windows("/", "Users", "alice")}`, COMPUTER],
    ["a folder that a compiler gets", `cc -I${unix("Users", "alice", "inc")} -c a.c`, COMPUTER],
    ["the folder of a system's headers", `cc -isystem${unix("Users", "alice", "inc")}`, COMPUTER],
    ["a link that opens an editor", `vscode:/${unix("file", "Users", "alice", "a.ts:3")}`, COMPUTER],
    ["a file URL with its computer", `file://mac-1${unix("Users", "alice", "a.html")}`, COMPUTER],
    ["a Mac's temporary folder by its short name", `TMPDIR=${unix("var", "folders", "ab/x1/T/")}`, COMPUTER],
    ["a tailnet host", `https://${tailnet("build-1", "tail1234")}/logs`, TAILNET],
    ["a session", `Done in ${session("7f3KQ9dLm2XcVb8NpRt5Zw")}`, SESSION],
  ])("reports %s", (_, line, what) => {
    expect(whats(line)).toStrictEqual([what]);
  });

  it.each([
    ["a prefix that code compares with", `path.startsWith("${unix("Users", "")}")`],
    ["the other one", `path.startsWith("${unix("private", "var", "")}")`],
    ["a placeholder", `cd ${unix("Users", "<you>", "app")} ${unix("Users", "you", "app")}`],
    [
      "names that stand for anyone",
      `${unix("Users", "me", "a")} ${unix("Users", "test", "a")} ${unix("Users", "someone", "a")}`,
    ],
    ["the same on Windows", `${windows("\\", "Users", "me", "a")} ${windows("\\", "Users", "Username", "")}`],
    ["a variable", `${unix("Users", "$USER", "app")} ${unix("Users", "{name}", "app")}`],
    ["the same alone", `HOME=${unix("Users", "$USER")} HOME=${unix("Users", "me")} "cwd": "${unix("Users", "<you>")}"`],
    ["names cut short", `${unix("Users", "...", "app")} ${unix("var", "folders", "...")}`],
    ["the other prefix of a Mac", `path.startsWith("${unix("var", "folders", "")}")`],
    ["a route that ends with the name", `GET ${unix("Users", "alice")}`],
    ["the same in a router", `{ path: "${unix("Users", "search")}", url: "${unix("Users", "list")}" }`],
    ["a lower-case route below another one", `root: "${unix("users", "list")}", prefix="${unix("Users", "list")}"`],
    ["a folder of the code", `- app${unix("Users", "Handlers", "a.ts")} my-app${unix("Users", "List", "a.ts")}`],
    ["a local web address", `http://localhost${unix("Users", "alice", "profile")}`],
    ["the home folder of GitHub's runner", unix("Users", "runner", "work/app")],
    ["the shared folder", unix("Users", "Shared", "app")],
    ["a route", `GET ${unix("scim", "v2", "Users", "42", "groups")}`],
    ["a route with a parameter", `app.get("${unix("Users", ":id", "groups")}")`],
    ["a web address", `https://example.com${unix("Users", "alice", "profile")}`],
    ["a container's home folder", "WORKDIR /home/app/src"],
    ["no name on Windows", `${windows("\\", "Users", "")} ${windows("\\", "Users", "Public", "a")}`],
    ["the example host", `https://${tailnet("host", "example")}`],
    ["a tailnet called that", tailnet("devbox", "tailnet")],
    ["any tailnet", `*.${tailnet()} <tailnet>.${tailnet()}`],
    ["a longer domain", `${tailnet("api", "acme")}work`],
    ["a session's shape", session("x".repeat(26))],
    ["a made-up session, with no digit", session("linked".repeat(4))],
    ["a name with the same letters", `ses_configuration_set proces${session("a1".repeat(12))}`],
  ])("says nothing about %s", (_, line) => {
    expect(whats(line)).toStrictEqual([]);
  });

  it("reads added lines only, and says where each one is", () => {
    const leak = unix("Users", "alice", "app");
    const diff = [
      "diff --git a/src/a b.ts b/src/a b.ts",
      "--- a/src/a b.ts\t",
      "+++ b/src/a b.ts\t",
      "@@ -3,3 +3,3 @@ function f() {",
      ` const before = "${leak}";`,
      `-const old = "${leak}";`,
      "+const clean = 1;",
      ` const after = "${leak}";`,
      "@@ -20 +20,2 @@",
      `-${leak}`,
      "\\ No newline at end of file",
      "+one",
      `+${leak}`,
      "\\ No newline at end of file",
      adds("src/b.ts", 7, leak),
    ].join("\n");
    expect(auditPublicHygiene(diff)).toStrictEqual([
      { file: "src/a b.ts", line: 21, what: COMPUTER },
      { file: "src/b.ts", line: 7, what: COMPUTER },
    ]);
  });

  it("reads a name that git puts in quotes", () => {
    const leak = unix("Users", "alice", "app");
    const quoted = (name: string): string =>
      [`diff --git "a/${name}" "b/${name}"`, "new file mode 100644", "--- /dev/null", `+++ "b/${name}"`].join("\n");
    const diff = [
      adds("src/before.ts", 1, "const clean = 1;"),
      quoted(String.raw`src\"x.ts`),
      "@@ -0,0 +1 @@",
      `+${leak}`,
      quoted(String.raw`tab\tname\\\001.ts`),
      "@@ -0,0 +1 @@",
      `+${leak}`,
      quoted(String.raw`a \"b\"/HANDOFF.md`),
      String.raw`diff --git a/plain.md "b/\"new\".md"`,
      "similarity index 90%",
      "rename from plain.md",
      String.raw`rename to "\"new\".md"`,
      "@@ -4 +4 @@",
      "-old",
      `+${leak}`,
    ].join("\n");
    expect(auditPublicHygiene(diff)).toStrictEqual([
      { file: 'src"x.ts', line: 1, what: COMPUTER },
      { file: "tab\tname\\\u0001.ts", line: 1, what: COMPUTER },
      { file: 'a "b"/HANDOFF.md', line: 0, what: HANDOFF },
      { file: '"new".md', line: 4, what: COMPUTER },
    ]);
  });

  it("reads each commit of a log, with its message", () => {
    const leak = unix("Users", "alice", "app");
    const log = [
      "commit abc1234",
      "    fix: the path",
      "    ",
      `    It was ${leak}`,
      "",
      adds("src/a.ts", 2, "commit 9999999", `const a = "${leak}";`),
      "commit def5678",
      "    docs: nothing",
      "",
      adds("src/b.ts", 1, leak),
    ].join("\n");
    expect(auditPublicHygiene(log)).toStrictEqual([
      { commit: "abc1234", file: "", line: 3, what: COMPUTER },
      { commit: "abc1234", file: "src/a.ts", line: 3, what: COMPUTER },
      { commit: "def5678", file: "src/b.ts", line: 1, what: COMPUTER },
    ]);
  });

  it("takes an added line that looks like a header for what it is", () => {
    const diff = adds("src/a.ts", 1, "++ b/src/other.ts", "@@ -1,0 +90,1 @@", unix("Users", "alice", "app"));
    expect(auditPublicHygiene(diff)).toStrictEqual([{ file: "src/a.ts", line: 3, what: COMPUTER }]);
  });

  it("reports a handoff note that is new, in any folder, also an empty one and one that got its name", () => {
    const created = (file: string): string => `diff --git a/${file} b/${file}\nnew file mode 100644\nindex 0..1\n`;
    const diff = [
      created("HANDOFF.md"),
      created("docs/AGENT-NOTES.md"),
      "diff --git a/notes.md b/REVIEW-TO-PARENT.md\nsimilarity index 100%\nrename from notes.md\nrename to REVIEW-TO-PARENT.md\n",
      created("docs/handoff.md"),
      created("docs/DESIGN-HANDOFF.md"),
    ].join("");
    expect(auditPublicHygiene(diff)).toStrictEqual([
      { file: "HANDOFF.md", line: 0, what: HANDOFF },
      { file: "docs/AGENT-NOTES.md", line: 0, what: HANDOFF },
      { file: "REVIEW-TO-PARENT.md", line: 0, what: HANDOFF },
    ]);
  });

  it("leaves a handoff note alone that was there before, and one that goes", () => {
    const gone = "diff --git a/HANDOFF.md b/HANDOFF.md\ndeleted file mode 100644\n--- a/HANDOFF.md\n+++ /dev/null\n";
    expect(auditPublicHygiene(adds("HANDOFF.md", 4, "More.") + gone)).toStrictEqual([]);
  });

  it.each(["check-public-hygiene.ts", "check-public-hygiene.test.ts"])("finds nothing in %s", (name) => {
    const lines = readFileSync(join(import.meta.dirname, name), "utf8").split("\n");
    expect(auditPublicHygiene(adds(name, 1, ...lines))).toStrictEqual([]);
  });
});

describe("check-public-hygiene on a repository", () => {
  let dir = "";
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "coding-kit-hygiene-"));
    return () => {
      rmSync(dir, { recursive: true, force: true });
    };
  });
  const git = (...args: readonly string[]): void => {
    const identity = ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"];
    const res = spawnSync("git", [...identity, ...args], { cwd: dir, encoding: "utf8" });
    expect(res.stderr).toBe("");
    expect(res.status).toBe(0);
  };
  const runIn = (folder: string, ...args: readonly string[]) =>
    spawnSync(process.execPath, [join(import.meta.dirname, "check-public-hygiene.ts"), ...args], {
      cwd: join(dir, folder),
      encoding: "utf8",
    });
  const run = (...args: readonly string[]) => runIn("", ...args);
  const commit = (message: string): void => {
    git("add", "--all");
    git("commit", "--quiet", "--allow-empty", "-m", message);
  };
  const LEAK = `see ${unix("Users", "alice", "app")}\n`;
  /** A branch beside a `main` that has an old leak. */
  const branch = (): void => {
    git("init", "--quiet", "--initial-branch=main");
    writeFileSync(join(dir, "old.md"), LEAK);
    commit("first");
    git("switch", "--quiet", "-c", "feature");
  };

  it("reads what the branch adds, committed or not, whatever git's settings are", () => {
    branch();
    git("config", "diff.noprefix", "true");
    git("config", "color.ui", "always");
    git("config", "log.decorate", "full");
    expect(run("main")).toMatchObject({ status: 0, stdout: "", stderr: "" });

    mkdirSync(join(dir, "fixtures"));
    writeFileSync(join(dir, "fixtures/log.txt"), LEAK);
    commit("second");
    writeFileSync(join(dir, "old.md"), `${LEAK}\n${LEAK}`);

    const res = run("main");
    expect(res.status).toBe(1);
    expect(res.stderr).toContain(`fixtures/log.txt:1: ${COMPUTER}`);
    expect(res.stderr).toContain(`old.md:3: ${COMPUTER}`);
    // A log that everyone can read must not say it again.
    expect(res.stderr).not.toContain("alice");

    expect(run("--ignore=fixtures", "main").stderr).not.toContain("fixtures/");
    expect(run("--ignore=fix", "main").stderr).toContain("fixtures/log.txt:1");
    expect(run("--ignore=fixtures", "--ignore=old.md", "main")).toMatchObject({ status: 0, stderr: "" });
  });

  it("finds a leak that a later commit took out, and one in a message", () => {
    branch();
    writeFileSync(join(dir, "notes.md"), `one\n${LEAK}`);
    writeFileSync(join(dir, "HANDOFF.md"), "For you.\n");
    commit("add notes");
    rmSync(join(dir, "notes.md"));
    rmSync(join(dir, "HANDOFF.md"));
    commit("take them out");
    commit(`docs: nothing\n\n${LEAK}`);

    const { status, stderr } = run("main");
    expect(status).toBe(1);
    expect(stderr).toMatch(new RegExp(String.raw`^commit [0-9a-f]{7,}, notes\.md:2: ${COMPUTER}$`, "m"));
    expect(stderr).toMatch(new RegExp(String.raw`^commit [0-9a-f]{7,}, HANDOFF\.md: ${HANDOFF}$`, "m"));
    expect(stderr).toMatch(new RegExp(String.raw`^commit [0-9a-f]{7,}, line 3 of its message: ${COMPUTER}$`, "m"));
    expect(stderr).toContain("git rebase");
    expect(stderr).not.toContain("alice");
    expect(run("--ignore=notes.md", "main").stderr).not.toContain("notes.md");
  });

  it("reads what a merge itself changes, and not what it brings from main", () => {
    branch();
    writeFileSync(join(dir, "a.md"), "feature\n");
    commit("on the branch");
    git("switch", "--quiet", "main");
    writeFileSync(join(dir, "b.md"), LEAK);
    commit("another old leak");
    git("switch", "--quiet", "feature");
    git("merge", "--quiet", "--no-edit", "main");
    expect(run("main")).toMatchObject({ status: 0, stderr: "" });

    writeFileSync(join(dir, "a.md"), LEAK);
    git("add", "--all");
    git("commit", "--quiet", "--amend", "--no-edit");
    rmSync(join(dir, "a.md"));
    commit("take it out");
    expect(run("main").stderr).toMatch(/^commit [0-9a-f]{7,}, a\.md:1: /m);
  });

  it("reads the whole repository from a folder of it, and names a file with a quote", () => {
    branch();
    git("config", "diff.relative", "true");
    mkdirSync(join(dir, "docs"));
    writeFileSync(join(dir, "docs/clean.md"), "clean\n");
    writeFileSync(join(dir, 'src"x.ts'), LEAK);
    git("add", "--all");
    const { status, stderr } = runIn("docs", "main");
    expect(status).toBe(1);
    expect(stderr).toContain(`src"x.ts:1: ${COMPUTER}`);
  });

  it("refuses what would check nothing and pass", () => {
    branch();
    const res = run("no-such-branch");
    expect(res.status).toBe(2);
    expect(res.stderr).toContain("no-such-branch");
    expect(run("--ignored=fixtures", "main").status).toBe(2);
  });
});
