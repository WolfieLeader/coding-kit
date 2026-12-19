import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { evaluateTlaTsOutput, findTlaSpecs, runTlcSpec } from "./verify-tla.ts";

describe("verify-tla", () => {
  it("discovers both .tla and .tla.ts specs in sorted order", () => {
    const dir = mkdtempSync(join(tmpdir(), "coding-kit-tla-"));
    try {
      writeFileSync(join(dir, "z.tla"), "");
      writeFileSync(join(dir, "a.tla.ts"), "");
      writeFileSync(join(dir, "ignore.ts"), "");
      expect(findTlaSpecs(dir).map((p) => p.split("/").pop())).toEqual(["a.tla.ts", "z.tla"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("fails tla-ts runs when any exported function is skipped despite exit code 0", () => {
    expect(evaluateTlaTsOutput(0, "Checked 42 distinct states. No errors.")).toEqual({
      ok: true,
      output: "Checked 42 distinct states. No errors.",
    });

    const skipped = evaluateTlaTsOutput(0, "tla-ts calls no async functions: skipping handleWebhook");
    expect(skipped.ok).toBe(false);
    expect(skipped.output).toContain("skipped one or more exported functions");

    expect(evaluateTlaTsOutput(1, "Invariant Safety violated").ok).toBe(false);
  });

  it("refuses checking a .tla.ts file when only Java TLC is configured", () => {
    const res = runTlcSpec({ kind: "tlc", program: "tlc", baseArgs: [] }, "/tmp/model.tla.ts");
    expect(res.ok).toBe(false);
    expect(res.output).toContain("tla-ts");
  });
});
