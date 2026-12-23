import { describe, expect, it } from "vitest";

import { runDecoyEval, type DecoyCase } from "./decoy-harness.ts";

describe("runDecoyEval", () => {
  const cases: readonly DecoyCase<string>[] = [
    {
      id: "sql-concat",
      description: "detect raw SQL string interpolation without flagging parameterized queries or prose",
      buggy: 'db.execute("DELETE FROM users WHERE id = " + userId)',
      clean: `db.execute(sql\`DELETE FROM users WHERE id = \${userId}\`)`,
      decoy: 'const docs = "Never run DELETE FROM users WHERE id = " + exampleLabel;',
    },
  ];

  it("passes when the detector catches buggy and stays silent on clean and decoy", async () => {
    const summary = await runDecoyEval(cases, (code) => ({
      detectedBug: /db\.execute\(\s*["'][^"']*["']\s*\+/.test(code),
    }));

    expect(summary.ok).toBe(true);
    expect(summary.passed).toBe(1);
    expect(summary.buggyCount).toBe(1);
    expect(summary.cleanCount).toBe(1);
    expect(summary.decoyCount).toBe(1);
    expect(summary.recall).toBe(1);
    expect(summary.cleanFalsePositiveRate).toBe(0);
    expect(summary.decoyFalsePositiveRate).toBe(0);
  });

  it("fails closed on an empty suite instead of reporting recall: 1", async () => {
    const empty = await runDecoyEval([], () => ({ detectedBug: false }));
    expect(empty.ok).toBe(false);
    expect(empty.recall).toBe(0);
    expect(empty.buggyCount).toBe(0);
    expect(empty.error).toContain("empty");
  });

  it("fails loudly when a noisy detector cries wolf on the decoy variant", async () => {
    const summary = await runDecoyEval(cases, (code) => ({
      detectedBug: code.includes("DELETE FROM users"),
      detail: "naive substring match",
    }));

    expect(summary.ok).toBe(false);
    expect(summary.recall).toBe(1);
    expect(summary.decoyFalsePositiveRate).toBe(1);
    expect(summary.results[0]?.failures).toStrictEqual([
      "false positive on clean variant (naive substring match)",
      "cried wolf on decoy variant (naive substring match)",
    ]);
  });
});
