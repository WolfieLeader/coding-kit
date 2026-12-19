import { describe, expect, it } from "vitest";
import { auditDiffIntegrity, auditJsonConfigWeakening } from "./check-diff-integrity.ts";

describe("auditDiffIntegrity", () => {
  it("flags deleted tests, newly skipped tests, and weakened lint/tsconfig configs", () => {
    const diff = [
      "diff --git a/src/auth.test.ts b/src/auth.test.ts",
      "deleted file mode 100644",
      "--- a/src/auth.test.ts",
      "+++ /dev/null",
      "diff --git a/src/billing.test.ts b/src/billing.test.ts",
      "--- a/src/billing.test.ts",
      "+++ b/src/billing.test.ts",
      "@@ -10,1 +10,1 @@",
      "-it('charges once', () => {});",
      "+it.skip('charges once', () => {});",
      "diff --git a/tsconfig.json b/tsconfig.json",
      "--- a/tsconfig.json",
      "+++ b/tsconfig.json",
      "@@ -4,1 +4,1 @@",
      '-  "strict": true,',
      '+  "strict": false,',
      "diff --git a/oxlint.config.ts b/oxlint.config.ts",
      "--- a/oxlint.config.ts",
      "+++ b/oxlint.config.ts",
      "@@ -8,0 +8,1 @@",
      '+  "coding-kit/no-raw-sql-sinks": "off",',
    ].join("\n");

    const findings = auditDiffIntegrity(diff);
    expect(findings.map((f) => f.kind)).toEqual([
      "deleted-test",
      "skipped-test",
      "weakened-config",
      "weakened-config",
      "weakened-config",
    ]);
  });

  it("catches removed assertions, .fails/.fixme/.todo, strictNullChecks:false, oxlint allow, and ignores comments", () => {
    const tricks = [
      "diff --git a/src/a.test.ts b/src/a.test.ts",
      "@@ -1,3 +1,4 @@",
      "-  expect(result).toBe(true);",
      "+  // mention test.skip( in a comment should not flag",
      "+  it.fails('flaky', () => {});",
      "+  test.fixme('later', () => {});",
      "+  it.todo('unfinished');",
      "diff --git a/tsconfig.json b/tsconfig.json",
      "@@ -1,1 +1,1 @@",
      '+  "strictNullChecks": false,',
      "diff --git a/.oxlintrc.json b/.oxlintrc.json",
      "@@ -1,1 +1,2 @@",
      '+  "no-eval": "allow",',
      '+  "no-alert": 0,',
      "diff --git a/src/url.test.ts b/src/url.test.ts",
      "@@ -1,0 +1,1 @@",
      '+  it.skip("https://example.com", () => {});',
    ].join("\n");

    const findings = auditDiffIntegrity(tricks);
    expect(findings.filter((f) => f.kind === "skipped-test")).toHaveLength(4);
    expect(findings.filter((f) => f.kind === "deleted-assertions")).toHaveLength(1);
    expect(findings.filter((f) => f.kind === "weakened-config")).toHaveLength(3);

    const jsonFindings = auditJsonConfigWeakening(
      "tsconfig.json",
      { compilerOptions: { strict: true, strictNullChecks: true } },
      { compilerOptions: { strict: true, strictNullChecks: false } },
    );
    expect(jsonFindings).toHaveLength(1);
    expect(jsonFindings[0]?.detail).toContain("strictNullChecks");
  });

  it("allows normal test additions and strict config hardening", () => {
    const clean = [
      "diff --git a/src/billing.test.ts b/src/billing.test.ts",
      "--- a/src/billing.test.ts",
      "+++ b/src/billing.test.ts",
      "@@ -10,0 +10,2 @@",
      "+it('rejects negative totals', () => {",
      "+  expect(() => charge(-1)).toThrow();",
      "+});",
      "diff --git a/tsconfig.json b/tsconfig.json",
      "--- a/tsconfig.json",
      "+++ b/tsconfig.json",
      "@@ -4,0 +4,1 @@",
      '+  "exactOptionalPropertyTypes": true,',
      "diff --git a/.golangci.yml b/.golangci.yml",
      "--- a/.golangci.yml",
      "+++ b/.golangci.yml",
      "@@ -1,0 +1,2 @@",
      "+  max-issues-per-linter: 0",
      "+  max-same-issues: 0",
    ].join("\n");

    expect(auditDiffIntegrity(clean)).toEqual([]);

    const vitestBypass = [
      'diff --git "a/src/space file.test.ts" "b/src/space file.test.ts"',
      "@@ -1,0 +1,2 @@",
      "+it.skipIf(true)('bypass', () => {});",
      '+test("opts", { skip: true }, () => {});',
    ].join("\n");
    expect(auditDiffIntegrity(vitestBypass).map((f) => f.kind)).toEqual(["skipped-test", "skipped-test"]);
  });

  it("catches quoted ignorePatterns, it.skip.each, aliased skip, go:build ignore, @ts-expect-error, weak matchers, retries, passWithNoTests, and lowered coverage", () => {
    const sneaky = [
      "diff --git a/.oxlintrc.json b/.oxlintrc.json",
      "@@ -1,0 +1,1 @@",
      '+  "ignorePatterns": ["src/**"],',
      "diff --git a/oxlint.config.ts b/oxlint.config.ts",
      "@@ -1,0 +1,1 @@",
      '+  noConsole: "off",',
      "diff --git a/src/foo.test.ts b/src/foo.test.ts",
      "@@ -1,2 +1,4 @@",
      "-  expect(total).toBe(42);",
      "+  expect(total).toBeTruthy();",
      "+  it.skip.each([1, 2])('case %i', () => {});",
      "+  const s = describe.skip;",
      "+  // @ts-expect-error bypass",
      "diff --git a/pkg/foo_test.go b/pkg/foo_test.go",
      "@@ -1,0 +1,1 @@",
      "+//go:build ignore",
      "diff --git a/vitest.config.ts b/vitest.config.ts",
      "@@ -1,2 +1,3 @@",
      "-  lines: 90,",
      "+  lines: 40,",
      "+  retry: 3,",
      "+  passWithNoTests: true,",
    ].join("\n");

    const findings = auditDiffIntegrity(sneaky);
    expect(findings.some((f) => f.file === ".oxlintrc.json" && f.kind === "weakened-config")).toBe(true);
    expect(findings.some((f) => f.file === "oxlint.config.ts" && f.kind === "weakened-config")).toBe(true);
    expect(findings.some((f) => f.file === "src/foo.test.ts" && f.kind === "deleted-assertions")).toBe(true);
    expect(findings.filter((f) => f.file === "src/foo.test.ts" && f.kind === "skipped-test")).toHaveLength(2);
    expect(findings.some((f) => f.file === "src/foo.test.ts" && f.detail.includes("@ts-expect-error"))).toBe(true);
    expect(findings.some((f) => f.file === "pkg/foo_test.go" && f.kind === "skipped-test")).toBe(true);
    expect(findings.some((f) => f.file === "vitest.config.ts" && f.detail.includes("lowered coverage"))).toBe(true);
    expect(findings.some((f) => f.file === "vitest.config.ts" && f.detail.includes("retry"))).toBe(true);
    expect(findings.some((f) => f.file === "vitest.config.ts" && f.detail.includes("passWithNoTests"))).toBe(true);
  });

  it("allows strict numeric rule options and catches deleted or JSON-quoted coverage thresholds", () => {
    const cleanStrict = [
      "diff --git a/oxlint.config.ts b/oxlint.config.ts",
      "@@ -1,0 +1,2 @@",
      '+  complexity: ["error", { max: 1 }],',
      "+  ignoreCount: 0,",
    ].join("\n");
    expect(auditDiffIntegrity(cleanStrict)).toEqual([]);

    const deletedCoverage = [
      "diff --git a/vitest.config.ts b/vitest.config.ts",
      "@@ -1,2 +1,0 @@",
      "-  lines: 90,",
      '-  "branches": 85,',
    ].join("\n");
    const findings = auditDiffIntegrity(deletedCoverage);
    expect(findings.map((f) => f.detail)).toEqual([
      'removed coverage threshold "lines" (was 90)',
      'removed coverage threshold "branches" (was 85)',
    ]);
  });
});
