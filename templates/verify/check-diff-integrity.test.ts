import { describe, expect, it } from "vitest";
import { auditDiffIntegrity } from "./check-diff-integrity.ts";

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
    ]);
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
});
