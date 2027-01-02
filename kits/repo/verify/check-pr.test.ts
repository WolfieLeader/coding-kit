import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { devNull, tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { appLines, breakingLines, releaseBrief, titleProblem, TYPES } from "./check-pr.ts";

const SCRIPT = join(import.meta.dirname, "check-pr.ts");

describe("titleProblem", () => {
  it.each([
    "feat(repo): add a brief",
    "fix: keep the last row",
    "feat(api)!: drop v1",
    "chore(deps-dev): bump vitest",
    "fix(packages/api): close the pool",
    // GitHub writes this one for the button that reverts a pull request.
    'Revert "feat(repo): add a brief"',
  ])("accepts %s", (title) => {
    expect(titleProblem(title)).toBeUndefined();
  });

  it.each([
    ["feat(api,web): add orders", "more than one scope"],
    ["feat(api, web)!: add orders", "more than one scope"],
    ["Add orders", "no Conventional Commit"],
    ["feature(api): add orders", "no Conventional Commit"],
    ["feat(api) add orders", "no Conventional Commit"],
    ["feat(): add orders", "no Conventional Commit"],
    ["feat(api): ", "no Conventional Commit"],
    ["Merge branch 'main' into feature", "no Conventional Commit"],
    ["", "no Conventional Commit"],
  ])("refuses %j", (title, says) => {
    expect(titleProblem(title)).toContain(says);
  });

  // A squash merge makes the title a commit subject, which the hook reads.
  it("knows the types of the commit-msg hook", () => {
    const hook = readFileSync(join(import.meta.dirname, "../githooks/commit-msg"), "utf8");
    expect(hook).toContain(`(${TYPES.join("|")})(`);
  });
});

describe("appLines", () => {
  it("counts what was added and deleted outside tests and docs", () => {
    expect(
      appLines("10\t5\tsrc/a.ts\n90\t0\tsrc/a.test.ts\n80\t0\tREADME.md\n-\t-\tlogo.png\n1\t1\tsrc/{a => b}/c.ts\n"),
    ).toBe(17);
  });
});

describe("breakingLines", () => {
  it("takes each line that starts with the tag, also from a body with Windows line ends", () => {
    const body = "Adds v2.\r\n\r\nBreaking: `GET /v1/orders` is gone: call `/v2/orders`\r\nBreaking: set `REGION`\r\n";
    expect(breakingLines(body)).toStrictEqual(["`GET /v1/orders` is gone: call `/v2/orders`", "set `REGION`"]);
  });

  it("takes the footer of Conventional Commits, and the subject of a commit with only a `!`", () => {
    expect(breakingLines("feat(api): x\n\nBREAKING CHANGE: no v1\nBREAKING-CHANGE: no v0")).toStrictEqual([
      "no v1",
      "no v0",
    ]);
    expect(breakingLines("feat(api)!: drop v1\n\nNobody calls it.")).toStrictEqual(["drop v1"]);
    expect(breakingLines("feat(api)!: drop v1\n\nBreaking: call v2")).toStrictEqual(["call v2"]);
  });

  it.each([
    "  Breaking: x",
    "- Breaking: x",
    "> Breaking: x",
    "Not Breaking: x",
    "Breaking:",
    "Breaking: none",
    "Breaking: N/A.",
  ])("leaves out %j", (line) => {
    expect(breakingLines(`fix: a\n\n${line}\n`)).toStrictEqual([]);
  });

  it("finds nothing in a pull request template that nobody filled in", () => {
    const template = readFileSync(join(import.meta.dirname, "../pull_request_template.md"), "utf8");
    expect(template).toContain("Breaking:");
    expect(breakingLines(template)).toStrictEqual([]);
  });
});

describe("releaseBrief", () => {
  const brief = releaseBrief({
    range: "origin/production..origin/main",
    commits: [
      { sha: "aaa1111", isMerge: true, message: "Merge pull request #7 from acme/v2\n\nBreaking: call v2\n" },
      { sha: "bbb2222", isMerge: false, message: "feat(api): add v2 for @acme/web\n\nBreaking: call v2\n" },
    ],
    bodies: ["Breaking: set `REGION`\n"],
    numstat: [
      "40\t2\tsrc/orders/api.ts",
      "9\t0\tdb/migrations/0007_orders.sql",
      "3\t1\tinfra/prod/main.tf",
      "5\t0\ttests/fixtures/migrations/0001.sql",
      "5\t0\tdocs/infra/plan.md\n",
    ].join("\n"),
  });
  const section = (heading: string): string => brief.split(/^## /m).find((part) => part.startsWith(heading)) ?? "";

  it("has a section for each question of a release", () => {
    expect([...brief.matchAll(/^## (.+)$/gm)].map(([, heading]) => heading)).toStrictEqual([
      "Backwards compatibility",
      "Blast radius",
      "Migrations",
      "Infra",
      "Security",
      "Legal and compliance",
      "Included commits",
    ]);
  });

  it("names each breaking change once, from commits, merges and bodies", () => {
    expect(section("Backwards")).toContain("\n- call v2\n- set `REGION`\n");
  });

  it("counts the code, and names the migrations and the infrastructure that it changes", () => {
    expect(section("Blast")).toContain("55 app lines in 3 files");
    expect(section("Migrations")).toContain("\n- `db/migrations/0007_orders.sql`\n- [ ] ");
    expect(section("Infra")).toContain("\n- `infra/prod/main.tf`\n- [ ] ");
  });

  // A name after an @ in a pull request sends its owner a message. In a code block it doesn't.
  it("lists the commits in a code block, without the merges", () => {
    expect(section("Included")).toContain("```text\nbbb2222 feat(api): add v2 for @acme/web\n```");
    expect(section("Included")).not.toContain("aaa1111");
  });

  it("doesn't say that nothing breaks when no line says so", () => {
    const quiet = releaseBrief({ range: "a..b", commits: [], bodies: [], numstat: "" });
    expect(quiet).toContain("No commit or body has a `Breaking:` line.");
    expect(quiet).toContain("No changed file looks like a migration.");
  });
});

describe("the command", () => {
  const repo = mkdtempSync(join(tmpdir(), "coding-kit-pr-"));
  const git = (...args: readonly string[]): void => {
    const identity = ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"];
    const env = { ...process.env, GIT_CONFIG_GLOBAL: devNull };
    execFileSync("git", [...identity, ...args], { cwd: repo, stdio: "pipe", env });
  };
  const run = (...args: readonly string[]) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: repo, encoding: "utf8" });
    return { status, stdout, stderr };
  };

  beforeAll(() => {
    git("init", "--quiet", "--initial-branch=main");
    git("commit", "--quiet", "--allow-empty", "-m", "chore: start");
    git("branch", "production");
    mkdirSync(join(repo, "src"));
    writeFileSync(join(repo, "src/a.ts"), "line\n".repeat(501));
    writeFileSync(join(repo, "src/a.test.ts"), "line\n".repeat(2000));
    git("add", "--all");
    git("commit", "--quiet", "-m", "feat(api): add orders", "-m", "Breaking: set `REGION`");
  });
  afterAll(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it("warns about the size, and fails on it only with --strict-size", () => {
    const size = "501 app lines changed, and 500 is the limit";
    const args = ["--base=production", "--title=feat(api): add orders"];
    const warned = run(...args);
    expect(warned.status).toBe(0);
    expect(warned.stderr).toContain(`warning: ${size}`);
    const failed = run(...args, "--strict-size");
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain(`error: ${size}`);
    expect(run(...args, "--strict-size", "--max-app-lines=501")).toStrictEqual({
      status: 0,
      stdout: "ok: 501 app lines, and the title is a Conventional Commit\n",
      stderr: "",
    });
  });

  it("fails on a title with two scopes", () => {
    const { status, stderr } = run("--base=production", "--title=feat(api,web): add orders");
    expect(status).toBe(1);
    expect(stderr).toContain("more than one scope");
  });

  it("writes a release brief from git and the bodies that it gets", () => {
    writeFileSync(join(repo, "body.md"), "Breaking: call `/v2`\n");
    const { status, stdout, stderr } = run("--release-brief", "--base=production", "--head=main", "--body=body.md");
    expect({ status, stderr }).toStrictEqual({ status: 0, stderr: "" });
    expect(stdout).toContain("\n- set `REGION`\n- call `/v2`\n");
    expect(stdout).toMatch(/^[0-9a-f]{7,} feat\(api\): add orders$/m);
  });

  // Each of these would check nothing and pass.
  it.each([
    [["--base=gone"], "gone...HEAD"],
    [["--base=--output=x"], "--output=x...HEAD"],
    [["--base="], "--base is empty"],
    [["--base=production", "--max-app-lines=many"], "--max-app-lines"],
    [["--base=production", "--body=body.md"], "--body"],
    [["--base=production", "--release-brief", "--title=x"], "--title"],
    [["--base=main", "--release-brief"], "no commit"],
    [["--bse=production"], "--bse"],
  ])("ends with 2 for %j", (args, says) => {
    const { status, stdout, stderr } = run(...args);
    expect({ status, stdout }).toStrictEqual({ status: 2, stdout: "" });
    expect(stderr).toContain(says);
  });
});
