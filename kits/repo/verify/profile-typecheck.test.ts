import { describe, expect, it } from "vitest";

import { checkTypecheckBudget, parseExtendedDiagnostics, parseProfileArgs } from "./profile-typecheck.ts";

describe("profile-typecheck", () => {
  it("parses extendedDiagnostics output and enforces time, memory, and instantiation budgets", () => {
    const sample = [
      "Files:                         412",
      "Lines of Library:            40120",
      "Instantiations:             185420",
      "Memory used:               214500K",
      "Check time:                  1.84s",
      "Total time:                  2.41s",
    ].join("\n");

    const metrics = parseExtendedDiagnostics(sample);
    expect(metrics).toStrictEqual({
      files: 412,
      instantiations: 185_420,
      memoryUsedK: 214_500,
      checkTimeSeconds: 1.84,
      totalTimeSeconds: 2.41,
    });

    const pass = checkTypecheckBudget(metrics, {
      maxTotalSeconds: 5,
      maxCheckSeconds: 3,
      maxMemoryK: 300_000,
      maxInstantiations: 250_000,
    });
    expect(pass.ok).toBe(true);
    expect(pass.violations).toStrictEqual([]);

    const fail = checkTypecheckBudget(metrics, {
      maxTotalSeconds: 2.0,
      maxMemoryK: 200_000,
      maxInstantiations: 100_000,
    });
    expect(fail.ok).toBe(false);
    expect(fail.violations).toHaveLength(3);
  });

  it("fails closed when a budgeted metric is absent or invalid (NaN / negative)", () => {
    const missing = checkTypecheckBudget(parseExtendedDiagnostics("no diagnostics here"), {
      maxTotalSeconds: 5,
    });
    expect(missing.ok).toBe(false);
    expect(missing.violations[0]).toContain("missing 'Total time'");

    const nanBudget = checkTypecheckBudget({ totalTimeSeconds: 999 }, { maxTotalSeconds: Number.NaN });
    expect(nanBudget.ok).toBe(false);
    expect(nanBudget.violations[0]).toContain("invalid maxTotalSeconds");
  });

  it("parses --flag=value and --flag value, rejecting unknown flags and missing budgets", () => {
    const eqParsed = parseProfileArgs(["--program=tsrs", "--project=tsconfig.json", "--max-total-s=2.5"]);
    expect(eqParsed).toStrictEqual({
      ok: true,
      program: "tsrs",
      project: "tsconfig.json",
      budget: { maxTotalSeconds: 2.5 },
    });

    const unknown = parseProfileArgs(["--bogus-flag", "--max-total-s=2"]);
    expect(unknown.ok).toBe(false);

    const noBudget = parseProfileArgs(["--project=tsconfig.json"]);
    expect(noBudget.ok).toBe(false);
  });
});
