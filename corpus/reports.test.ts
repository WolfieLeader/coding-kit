import { describe, expect, it } from "vitest";

import { formatReports, merge, parseReports, renderScores, score } from "./reports.ts";

const RECORD = "false\ta/b/x.ts:2:1\ta fixed value\n-\ta/b/x.ts:3:1\nreal\ta/b/y.ts:1:1\ta token in a log\n";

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
    expect(formatReports(after)).toBe("-\ta/b/x.ts:3:1\nmissed\ta/b/y.ts:1:1\ta token in a log\n-\ta/b/z.ts:9:1\n");
  });

  it("keeps a missed report until the rule finds it again", () => {
    const missed = merge(parseReports(RECORD), []);
    expect(merge(missed, []).get("a/b/y.ts:1:1")?.label).toBe("missed");
    expect(merge(missed, ["a/b/y.ts:1:1"]).get("a/b/y.ts:1:1")).toEqual({ label: "real", reason: "a token in a log" });
  });

  it("scores labeled reports only, and rounds down", () => {
    expect(score(parseReports(RECORD))).toBe(0.5);
    expect(score(parseReports("-\ta/b/x.ts:3:1\n"))).toBeUndefined();
    const almost = new Map(
      Array.from({ length: 200 }, (_, i) => [`a/b/x.ts:${String(i)}:1`, { label: i < 11 ? "false" : "real", reason: "r" }] as const),
    );
    expect(renderScores(new Map([["go", new Map([["rule", almost]])]]))).toContain("| `rule` | 200 | 200 | 189 | 🔧 94% |");
  });
});
