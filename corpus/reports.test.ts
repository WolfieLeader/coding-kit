import { describe, expect, it } from "vitest";

import {
  checkReasons,
  formatReports,
  merge,
  parseReasons,
  parseReports,
  renderScores,
  score,
} from "./reports.ts";

const RECORD =
  "false\ta/b/x.ts:2:1\ta fixed value\n-\ta/b/x.ts:3:1\nreal\ta/b/y.ts:1:1\ta token in a log\n";

describe("reports", () => {
  it("reads back what it writes, in one order", () => {
    expect(formatReports(parseReports(RECORD))).toBe(RECORD);
    expect(formatReports(new Map([...parseReports(RECORD)].toReversed()))).toBe(RECORD);
  });

  it("refuses an unknown label, and a label with no reason", () => {
    expect(() => parseReports("maybe\ta/b/x.ts:1:1\n")).toThrow("Not a report");
    expect(() => parseReports("false\ta/b/x.ts:1:1\n")).toThrow("needs a reason");
  });

  it("keeps labels, drops a false report that is gone, and keeps a real one as missed", () => {
    const after = merge(parseReports(RECORD), ["a/b/x.ts:3:1", "a/b/z.ts:9:1"]);
    expect(formatReports(after)).toBe(
      "-\ta/b/x.ts:3:1\nmissed\ta/b/y.ts:1:1\ta token in a log\n-\ta/b/z.ts:9:1\n",
    );
  });

  it("keeps a missed report until the rule finds it again", () => {
    const missed = merge(parseReports(RECORD), []);
    expect(merge(missed, []).get("a/b/y.ts:1:1")?.label).toBe("missed");
    expect(merge(missed, ["a/b/y.ts:1:1"]).get("a/b/y.ts:1:1")).toEqual({
      label: "real",
      reason: "a token in a log",
    });
  });

  it("keeps a report dropped on purpose, until the rule makes it again", () => {
    const dropped = parseReports("dropped\ta/b/y.ts:1:1\tone real ticker, for 30 false ones\n");
    expect(merge(dropped, [])).toEqual(dropped);
    expect(merge(dropped, ["a/b/y.ts:1:1"]).get("a/b/y.ts:1:1")?.label).toBe("real");
    expect(score(dropped, 1000)).toMatchObject({ reports: 0, labeled: 0 });
  });
});

describe("score", () => {
  const reports = (real: number, wrong: number, open = 0) =>
    new Map(
      Array.from({ length: real + wrong + open }, (_, i) => {
        const label = i < real ? "real" : i < real + wrong ? "false" : "-";
        return [`a/b/x.ts:${String(i)}:1`, { label, reason: "r" }] as const;
      }),
    );

  it.each([
    ["trusted", reports(19, 1), 1000],
    ["noisy", reports(18, 2), 1000],
    ["quiet", reports(0, 1), 1001],
    ["noisy", reports(0, 1), 1000],
    // One real report proves nothing about the ones to come.
    ["quiet", reports(1, 0), 1000],
    ["unknown", reports(0, 0, 3), 1000],
    ["silent", reports(0, 0), 1000],
  ] as const)("is %s", (verdict, given, files) => {
    expect(score(given, files).verdict).toBe(verdict);
  });

  it("predicts the false reports among those without a label", () => {
    expect(score(reports(5, 5, 90), 1000).noise).toBe(50);
  });

  const kits = new Map([
    [
      "go",
      new Map([
        ["calm", reports(20, 0)],
        ["loud", reports(1, 9)],
      ]),
    ],
  ] as const);
  const files = { typescript: 0, go: 1000 };

  it("puts the noisiest rule first, and says why it stays on", () => {
    const text = renderScores(kits, files, parseReasons("loud\tit finds the worst bugs\n"));
    expect(text).toContain("| `loud` | it finds the worst bugs |");
    expect(text).toContain(
      "| `loud` | 🔧 noisy | 9.0 | 10 | 10 | 10% |  |\n| `calm` | ✅ trusted | 0.0 | 20 | 20 | 100% |  |",
    );
  });

  it("wants a reason for each noisy rule, and for no other", () => {
    const check = (text: string) => checkReasons(kits, files, parseReasons(text));
    expect(check("loud\tit finds the worst bugs\n")).toEqual([]);
    expect(check("calm\tit was loud once\n")).toEqual([
      "loud is noisy: narrow it, make it optional, or say why it stays on.",
      "calm is not noisy: delete its reason.",
    ]);
    expect(() => parseReasons("loud\n")).toThrow("needs a reason");
  });
});
