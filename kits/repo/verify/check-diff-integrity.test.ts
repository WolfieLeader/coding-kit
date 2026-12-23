import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { auditBaseline, auditDiff } from "./check-diff-integrity.ts";

/** A diff of one file, as `git diff --unified=0` prints it. */
function change(file: string, ...lines: readonly string[]): string {
  return [`diff --git a/${file} b/${file}`, `--- a/${file}`, `+++ b/${file}`, "@@ -1 +1 @@", ...lines, ""].join("\n");
}
const deleted = (file: string, ...lines: readonly string[]): string =>
  change(file, ...lines).replace("\n---", "\ndeleted file mode 100644\n---");

describe("auditDiff", () => {
  it("stops a strict compiler option turned off without a reason", () => {
    expect(auditDiff(change("apps/web/tsconfig.json", '-    "strict": true,', '+    "strict": false,'))).toMatchObject({
      stops: ['apps/web/tsconfig.json turns off "strict": say why in a comment on that line'],
    });
    const reasoned = auditDiff(change("tsconfig.json", '+    "noImplicitReturns": false, // the generated client'));
    expect(reasoned.stops).toStrictEqual([]);
    expect(reasoned.looks[0]).toBe('tsconfig.json turns off "noImplicitReturns": the generated client');
    expect(auditDiff(change("tsconfig.json", '-  "strict": true')).looks[0]).toBe("tsconfig.json no longer sets strict");
    expect(auditDiff(change("tsconfig.json", '-  "strict": true', '+  "strict": true,')).looks).toHaveLength(1);
    expect(auditDiff(change("src/data.json", '+  "strict": false')).stops).toStrictEqual([]);
  });

  it("reads an option whose value is on the next line", () => {
    const split = change("tsconfig.json", '+    "strict":', "+      false,", "+    // loose for now");
    expect(auditDiff(split).stops).toStrictEqual(['tsconfig.json turns off "strict": say why in a comment on that line']);
  });

  it("reads a file that .gitattributes keeps out of a diff", () => {
    const dir = mkdtempSync(join(tmpdir(), "integrity-"));
    const run = (command: string, ...args: readonly string[]): ReturnType<typeof spawnSync> =>
      spawnSync(command, args, { cwd: dir, encoding: "utf8", env: { ...process.env, GITHUB_STEP_SUMMARY: undefined } });
    try {
      run("git", "init", "-q", "-b", "main");
      run("git", "config", "user.name", "Test");
      run("git", "config", "user.email", "test@example.com");
      writeFileSync(join(dir, "tsconfig.json"), '{ "strict": true }\n');
      run("git", "add", ".");
      run("git", "commit", "-q", "-n", "-m", "a");
      writeFileSync(join(dir, ".gitattributes"), "tsconfig.json -diff\n");
      writeFileSync(join(dir, "tsconfig.json"), '{ "strict": false }\n');
      run("git", "add", ".");
      const { status, stdout, stderr } = run("node", join(import.meta.dirname, "check-diff-integrity.ts"), "main");
      expect(stderr).toContain('tsconfig.json turns off "strict"');
      expect(stdout).toContain("files that decide what passes: .gitattributes");
      expect(status).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("lists deleted tests, and none that only moved", () => {
    expect(auditDiff(deleted("src/pay.test.ts", "-pay();")).looks).toStrictEqual(["test files deleted: src/pay.test.ts"]);
    const moved = "diff --git a/src/pay.test.ts b/src/billing/pay.test.ts\nsimilarity index 100%\nrename from src/pay.test.ts\n";
    expect(auditDiff(moved).looks).toStrictEqual([]);
    expect(auditDiff(deleted("src/pay.ts", "-pay();")).looks).toStrictEqual([]);
  });

  it("counts assertions over the whole branch, so a moved one isn't lost", () => {
    const removed = change("a.test.ts", "-expect(total).toBe(3);", "-expect(tax).toBe(1);");
    expect(auditDiff(removed).looks).toStrictEqual(["assertions down by 2: a.test.ts (-2)"]);
    expect(auditDiff(removed + change("b.test.ts", "+expect(total).toBe(3);", "+expect(tax).toBe(1);")).looks).toStrictEqual([]);
    expect(auditDiff(change("pay_test.go", '-	t.Fatalf("got %d", got)', "+	// t.Fatal(got)")).looks).toStrictEqual([
      "assertions down by 1: pay_test.go (-1)",
    ]);
  });

  it("reads an exact assertion turned into a loose one as one fewer", () => {
    expect(auditDiff(change("a.test.ts", "-expect(total).toBe(3);", "+expect(total).toBeTruthy();")).looks).toStrictEqual([
      "assertions down by 1: a.test.ts (-1)",
    ]);
  });

  it.each([
    ["a.test.ts", 'it.skip("pays", pay);'],
    ["a.test.ts", 'test.concurrent.only("pays", pay);'],
    ["a.spec.tsx", 'xit("pays", pay);'],
    ["pay_test.go", 't.Skip("needs Docker")'],
    ["pay_test.go", "//go:build ignore"],
  ])("lists a test that may not run: %s %s", (file, line) => {
    expect(auditDiff(change(file, `+${line}`)).looks).toStrictEqual([`tests that may not run: ${file}: ${line}`]);
    expect(auditDiff(change(file, `+// ${line}`)).looks).toStrictEqual([]);
  });

  it.each([
    ".github/workflows/ci.yml",
    ".githooks/pre-push",
    "scripts/verify.ts",
    "apps/web/oxlint.config.ts",
    "tsconfig.json",
    ".claude/settings.json",
    ".golangci.yml",
  ])("lists a file that decides what passes: %s", (file) => {
    expect(auditDiff(change(file, "+x")).looks).toStrictEqual([`files that decide what passes: ${file}`]);
  });

  it("says nothing about ordinary work", () => {
    const work = change("src/verify.ts", "+pay();") + change("a.test.ts", "-expect(a).toBe(1);", "+expect(a).toBe(2);");
    expect(auditDiff(work)).toStrictEqual({ stops: [], looks: [] });
  });
});

describe("auditBaseline", () => {
  const baseline = (files: Readonly<Record<string, Readonly<Record<string, number>>>>): string =>
    JSON.stringify(
      Object.fromEntries(
        Object.entries(files).map(([file, rules]) => [
          file,
          Object.fromEntries(Object.entries(rules).map(([rule, count]) => [rule, { count }])),
        ]),
      ),
    );
  const before = baseline({ "a.ts": { eqeqeq: 2 }, "b.ts": { eqeqeq: 1 } });
  const audit = (after: string, was: string | undefined = before): readonly string[] =>
    auditBaseline("oxlint-suppressions.json", was, after);

  it("accepts one that shrinks, or whose files move", () => {
    expect(audit(baseline({ "a.ts": { eqeqeq: 1 } }))).toStrictEqual([]);
    expect(audit(baseline({ "new/a.ts": { eqeqeq: 3 } }))).toStrictEqual([]);
  });

  it("stops one that grows", () => {
    expect(audit(baseline({ "a.ts": { eqeqeq: 4 } }))[0]).toContain("grew for eqeqeq, from 3 to 4");
    expect(audit(baseline({ "a.ts": { "no-debugger": 1 } }))[0]).toContain("grew for no-debugger, from 0 to 1");
  });

  it("accepts a first one, without the locked rules", () => {
    expect(auditBaseline("x.json", undefined, before)).toStrictEqual([]);
    expect(auditBaseline("x.json", undefined, baseline({ "a.ts": { "coding-kit/no-tls-verify-off": 1 } }))).toStrictEqual([
      "x.json silences coding-kit/no-tls-verify-off, which is locked: fix the code",
    ]);
  });
});
