import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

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
  const dir = mkdtempSync(join(tmpdir(), "coding-kit-hygiene-"));
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const git = (...args: readonly string[]): void => {
    const identity = ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"];
    const res = spawnSync("git", [...identity, ...args], { cwd: dir, encoding: "utf8" });
    expect(res.stderr).toBe("");
    expect(res.status).toBe(0);
  };
  const run = (...args: readonly string[]) =>
    spawnSync(process.execPath, [join(import.meta.dirname, "check-public-hygiene.ts"), ...args], {
      cwd: dir,
      encoding: "utf8",
    });

  it("reads what the branch adds, committed or not, whatever git's settings are", () => {
    const leak = `see ${unix("Users", "alice", "app")}\n`;
    git("init", "--quiet", "--initial-branch=main");
    writeFileSync(join(dir, "old.md"), leak);
    git("add", "--all");
    git("commit", "--quiet", "-m", "first");
    git("config", "diff.noprefix", "true");
    git("config", "color.ui", "always");
    git("switch", "--quiet", "-c", "feature");
    expect(run("main")).toMatchObject({ status: 0, stdout: "", stderr: "" });

    mkdirSync(join(dir, "fixtures"));
    writeFileSync(join(dir, "fixtures/log.txt"), leak);
    git("add", "--all");
    git("commit", "--quiet", "-m", "second");
    writeFileSync(join(dir, "old.md"), `${leak}\n${leak}`);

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

  it("refuses what would check nothing and pass", () => {
    const res = run("no-such-branch");
    expect(res.status).toBe(2);
    expect(res.stderr).toContain("no-such-branch");
    expect(run("--ignored=fixtures", "main").status).toBe(2);
  });
});
