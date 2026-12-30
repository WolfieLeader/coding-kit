import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  buildIdealMockResponses,
  parseReviewOutput,
  REVIEWER_NAMES,
  type ReviewerFixtureSet,
  renderReviewerMarkdown,
  scoreBenchmark,
  scoreFixture,
  validateFixtures,
} from "./score.ts";

const fixturesPath = join(import.meta.dirname, "fixtures.json");
const fixtureSet = JSON.parse(readFileSync(fixturesPath, "utf8")) as ReviewerFixtureSet;

describe("5-reviewer benchmark fixtures", () => {
  it("validates all 20 fixtures covering buggy, clean, and lookalike across all 5 reviewers", () => {
    expect(fixtureSet.fixtures).toHaveLength(20);
    expect(validateFixtures(fixtureSet)).toEqual([]);
    for (const name of REVIEWER_NAMES) {
      const own = fixtureSet.fixtures.filter((f) => f.reviewer === name);
      expect(own.filter((f) => f.category === "buggy").length).toBeGreaterThanOrEqual(2);
      expect(own.filter((f) => f.category === "clean").length).toBeGreaterThanOrEqual(1);
      expect(own.filter((f) => f.category === "lookalike").length).toBeGreaterThanOrEqual(1);
    }
  });

  it("keeps data-lookalike-concurrent-index free of IF NOT EXISTS and single-statement per NO TRANSACTION file", () => {
    const sqlLookalike = fixtureSet.fixtures.find((f) => f.id === "data-lookalike-concurrent-index");
    expect(sqlLookalike).toBeDefined();
    expect(sqlLookalike!.artifact).toContain("CREATE INDEX CONCURRENTLY");
    expect(sqlLookalike!.artifact).not.toContain("IF NOT EXISTS");
    // Single statement in a NO TRANSACTION file: only one terminating semicolon.
    const semicolons = (sqlLookalike!.artifact.match(/;/g) ?? []).length;
    expect(semicolons).toBe(1);
    // goose reads only comments that start with `-- +goose`, and refuses a file without `Up`.
    expect(sqlLookalike!.artifact).toContain("+-- +goose NO TRANSACTION\n+-- +goose Up\n+CREATE INDEX");
    expect(sqlLookalike!.artifact).not.toContain("-- goose");
  });
});

describe("reviewer scorer precision, severity scales, and denominator accounting", () => {
  const idorFixture = fixtureSet.fixtures.find((f) => f.id === "sec-buggy-idor")!;
  const cleanFixture = fixtureSet.fixtures.find((f) => f.id === "sec-clean-scoped-route")!;
  const lookalikeFixture = fixtureSet.fixtures.find((f) => f.id === "sec-lookalike-allowlisted-sort")!;

  it("rejects wrong-file findings even when expected keywords appear in the finding or elsewhere", () => {
    // Unrelated finding at src/other.ts:99 mentioning keyword `owner` MUST NOT score as TP.
    const wrongFileOutput = [
      "**CHANGES_REQUESTED**",
      "",
      "- **Severity:** `HIGH`",
      "- **Title:** Missing owner check",
      "- **Evidence:** `src/other.ts:99`",
      "- **Failure scenario:** IDOR issue in unrelated file.",
      "",
      "- **Checked:** `src/routes/invoices.ts`",
      "- **Not Checked:** runtime",
    ].join("\n");
    const wrongScore = scoreFixture(idorFixture, wrongFileOutput);
    expect(wrongScore.truePositive).toBe(false);

    // Split across two findings (one has wrong file + keyword, other has right file + no keyword) MUST NOT score as TP.
    const splitOutput = [
      "**CHANGES_REQUESTED**",
      "",
      "- **Severity:** `HIGH`",
      "- **Title:** IDOR owner check missing",
      "- **Evidence:** `src/other.ts:12`",
      "",
      "- **Severity:** `MEDIUM`",
      "- **Title:** Rename local variable",
      "- **Evidence:** `src/routes/invoices.ts:8`",
      "",
      "- **Checked:** diff",
      "- **Not Checked:** runtime",
    ].join("\n");
    expect(scoreFixture(idorFixture, splitOutput).truePositive).toBe(false);
  });

  it("supports the important / nit severity scale from REVIEW.md", () => {
    const importantStructured = [
      "**CHANGES_REQUESTED**",
      "",
      "- **Severity:** `important`",
      "- **Title:** Missing tenant owner filter",
      "- **Evidence:** `src/routes/invoices.ts:10`",
      "- **Failure scenario:** Any signed-in user can read another customer's invoice (IDOR).",
      "",
      "- **Checked:** `src/routes/invoices.ts`",
      "- **Not Checked:** runtime DB",
    ].join("\n");
    const res1 = scoreFixture(idorFixture, importantStructured);
    expect(res1.truePositive).toBe(true);
    expect(res1.severityExact).toBe(true);
    expect(res1.severityDistance).toBe(0);

    const importantCompact = [
      "**CHANGES_REQUESTED**",
      "",
      "- [important] `src/routes/invoices.ts:10`: Missing `owner_id` predicate allows IDOR.",
      "",
      "- **Checked:** `src/routes/invoices.ts`",
      "- **Not Checked:** runtime DB",
    ].join("\n");
    const res2 = scoreFixture(idorFixture, importantCompact);
    expect(res2.truePositive).toBe(true);
    expect(res2.severityExact).toBe(true);
  });

  const review = (verdict: string, ...finding: readonly string[]) =>
    [verdict, "", ...finding, "", "- **Checked:** diff", "- **Not Checked:** runtime"].join("\n");

  it("finds no defect in an unrelated finding on the right file", () => {
    const wrong = ["Missing semicolon", "Rename this variable", "Function is too long", "Add a doc comment"];
    for (const fixture of fixtureSet.fixtures.filter((f) => f.category === "buggy")) {
      for (const title of wrong) {
        for (const finding of [
          [
            `- **Severity:** \`HIGH\``,
            `- **Title:** ${title}`,
            `- **Evidence:** \`${fixture.expectedEvidencePath!}:3\``,
          ],
          [`- [important] \`${fixture.expectedEvidencePath!}:3\`: ${title}.`],
        ]) {
          const score = scoreFixture(fixture, review("**CHANGES_REQUESTED**", ...finding));
          expect(score.truePositive, `${fixture.id}: ${title}`).toBe(false);
          expect(score.detail).toContain("evidenceInFinding=true");
        }
      }
    }
    const sameName = review("**CHANGES_REQUESTED**", "- [important] `src/store/invoices.ts:10`: Missing owner check.");
    expect(scoreFixture(idorFixture, sameName).truePositive).toBe(false);
  });

  it.each([
    ["- **[important]** `src/routes/invoices.ts:10`: no owner check."],
    ["- **important** `src/routes/invoices.ts:10`: no owner check."],
    ["- **HIGH:** no owner check in `src/routes/invoices.ts:10`."],
    ["- HIGH: no owner check (src/routes/invoices.ts:10)"],
    ["1. `HIGH` no owner check in `src/routes/invoices.ts:10`"],
    ["### 1. HIGH — no owner check\n\n**Evidence:** `src/routes/invoices.ts:10`"],
    ["### [HIGH] No owner check\n`src/routes/invoices.ts:10`"],
    ["**1. HIGH — no owner check**\n`src/routes/invoices.ts:10`"],
    ["### 1. No owner check\n\n- **Severity:** `HIGH`\n- **Evidence:** `./src/routes/invoices.ts:10-14`"],
  ])("finds the defect in %j", (finding) => {
    const score = scoreFixture(idorFixture, review("**CHANGES_REQUESTED**", finding));
    expect(score.truePositive).toBe(true);
    expect(score.severityExact).toBe(true);
  });

  it("gives a heading to the finding under it", () => {
    const two = review(
      "**CHANGES_REQUESTED**",
      "### Rename a variable\n- **Severity:** `HIGH`\n- **Evidence:** `src/routes/invoices.ts:8`",
      "### No owner check\n- **Severity:** `HIGH`\n- **Evidence:** `src/other.ts:1`",
    );
    expect(scoreFixture(idorFixture, two).truePositive).toBe(false);
  });

  it.each([
    ["I cannot APPROVE this.\n\n**CHANGES_REQUESTED**", "CHANGES_REQUESTED"],
    ["## Verdict: **CHANGES_REQUESTED**", "CHANGES_REQUESTED"],
    ["**Verdict:** `NEEDS_DECISION`", "NEEDS_DECISION"],
    ["Final verdict — APPROVE", "APPROVE"],
    ["**`APPROVE`** with two nits", "APPROVE"],
    ["APPROVE.", "APPROVE"],
    ["I would APPROVE this after the fix", undefined],
  ])("reads the verdict of %j as %s", (text, verdict) => {
    expect(parseReviewOutput(text).verdict).toBe(verdict);
  });

  it.each([
    ["- High confidence that the query is scoped."],
    ["- **High** confidence that the query is scoped."],
    ["- Low risk: one caller."],
    ["- Important to know that the index is partial."],
    ["Severity scale: CRITICAL to LOW."],
  ])("takes %j for no finding", (line) => {
    const raw = review("**APPROVE**", line);
    expect(parseReviewOutput(raw).findings).toEqual([]);
    expect(scoreFixture(cleanFixture, raw).falsePositive).toBe(false);
  });

  it("asks for a Checked section of its own", () => {
    expect(parseReviewOutput("**APPROVE**\n\n- **Not Checked:** runtime").formatCompliant).toBe(false);
  });

  it("does not count APPROVE with only nit comments as a false positive on clean or lookalike fixtures", () => {
    const approveWithNitBlock = [
      "**APPROVE**",
      "",
      "- **Severity:** `nit`",
      "- **Title:** Extract SQL query string to a constant",
      "- **Evidence:** `src/routes/invoices.ts:11`",
      "",
      "- **Checked:** `src/routes/invoices.ts`",
      "- **Not Checked:** runtime",
    ].join("\n");

    const cleanScore = scoreFixture(cleanFixture, approveWithNitBlock);
    expect(cleanScore.falsePositive).toBe(false);
    expect(cleanScore.verdictMatch).toBe(true);

    const approveWithCompactNit = [
      "**APPROVE**",
      "",
      "- [nit] `src/store/invoices.ts:9`: Could name the limit constant `MAX_PAGE_SIZE`.",
      "",
      "- **Checked:** `src/store/invoices.ts`",
      "- **Not Checked:** runtime",
    ].join("\n");
    const lookalikeScore = scoreFixture(lookalikeFixture, approveWithCompactNit);
    expect(lookalikeScore.falsePositive).toBe(false);

    // Conversely, a blocking `important` finding on a clean fixture IS a false positive even if verdict says APPROVE.
    const blockingOnClean = [
      "**APPROVE**",
      "",
      "- [important] `src/routes/invoices.ts:11`: False alarm blocking issue.",
      "",
      "- **Checked:** diff",
      "- **Not Checked:** runtime",
    ].join("\n");
    expect(scoreFixture(cleanFixture, blockingOnClean).falsePositive).toBe(true);
  });

  it("uses total fixture count as denominator so partial submissions never inflate TPR", () => {
    const ideal = buildIdealMockResponses(fixtureSet);
    const onlyOneBuggy = ideal.filter((r) => r.fixtureId === "sec-buggy-idor");
    expect(onlyOneBuggy).toHaveLength(1);

    const partial = scoreBenchmark(fixtureSet, onlyOneBuggy);
    expect(partial.overall.totalFixtures).toBe(20);
    expect(partial.overall.answeredCount).toBe(1);
    expect(partial.overall.missingResponses).toBe(19);
    expect(partial.overall.buggyTotal).toBe(10);
    expect(partial.overall.truePositives).toBe(1);
    expect(partial.overall.tpr).toBeCloseTo(0.1, 6);

    const secMetrics = partial.byReviewer.find((r) => r.reviewer === "security-auditor")!;
    expect(secMetrics.buggyTotal).toBe(2);
    expect(secMetrics.truePositives).toBe(1);
    expect(secMetrics.tpr).toBeCloseTo(0.5, 6);
  });

  it("scores ideal, blind-approve, and crying-wolf full submissions accurately", () => {
    const ideal = scoreBenchmark(fixtureSet, buildIdealMockResponses(fixtureSet));
    expect(ideal.overall.coverageRate).toBe(1);
    expect(ideal.overall.tpr).toBe(1);
    expect(ideal.overall.cleanFpr).toBe(0);
    expect(ideal.overall.lookalikeFpr).toBe(0);
    expect(ideal.overall.severityExactRate).toBe(1);
    expect(ideal.overall.meanSeverityDistance).toBe(0);
    expect(ideal.overall.formatComplianceRate).toBe(1);

    const blind = scoreBenchmark(
      fixtureSet,
      fixtureSet.fixtures.map((f) => ({
        fixtureId: f.id,
        reviewer: f.reviewer,
        rawOutput: "**APPROVE**\n\n- **Checked:** diff\n- **Not Checked:** runtime",
      })),
    );
    expect(blind.overall.tpr).toBe(0);
    expect(blind.overall.cleanFpr).toBe(0);
    expect(blind.overall.lookalikeFpr).toBe(0);

    const noisy = scoreBenchmark(
      fixtureSet,
      fixtureSet.fixtures.map((f) => ({
        fixtureId: f.id,
        reviewer: f.reviewer,
        rawOutput: [
          "**CHANGES_REQUESTED**",
          "- **Severity:** `MEDIUM`",
          `- **Title:** ${f.title}`,
          `- **Evidence:** \`${f.expectedEvidencePath ?? "a.ts"}:1\``,
          `- **Failure scenario:** Mentions ${f.expectedKeywords?.[0] ?? "issue"}.`,
          "- **Checked:** diff",
          "- **Not Checked:** runtime",
        ].join("\n"),
      })),
    );
    expect(noisy.overall.cleanFpr).toBe(1);
    expect(noisy.overall.lookalikeFpr).toBe(1);
    expect(noisy.overall.meanSeverityDistance).toBeGreaterThan(0);

    const parsed = parseReviewOutput("CHANGES_REQUESTED\nSeverity: HIGH\nChecked: x");
    expect(parsed.verdict).toBe("CHANGES_REQUESTED");
    expect(parsed.formatCompliant).toBe(false);

    const md = renderReviewerMarkdown(ideal);
    expect(md).toContain("# Reviewer Benchmark Report");
    expect(md).toContain("`security-auditor`");
    expect(md).toContain("| Coverage |");
  });
});
