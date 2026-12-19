import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { evaluateTlaTsOutput, findTlaSpecs, resolveTlcCommand, runTlcSpec } from "./verify-tla.ts";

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

  it("model-checks lease-lock.tla.ts and idempotent-queue.tla.ts cleanly and catches a planted invariant violation", () => {
    const tlc = resolveTlcCommand();
    expect(tlc?.kind).toBe("tla-ts");
    if (tlc === null) return;

    const formalDir = dirname(fileURLToPath(import.meta.url));
    const leaseResult = runTlcSpec(tlc, join(formalDir, "lease-lock.tla.ts"));
    expect(leaseResult.ok, leaseResult.output).toBe(true);

    const queueResult = runTlcSpec(tlc, join(formalDir, "idempotent-queue.tla.ts"));
    expect(queueResult.ok, queueResult.output).toBe(true);

    const dir = mkdtempSync(join(tmpdir(), "coding-kit-tla-bug-"));
    try {
      const broken = join(dir, "broken.tla.ts");
      writeFileSync(
        broken,
        [
          "let completed = 0;",
          "export const finish = () => { completed += 1; };",
          "export const atMostOnce = () => completed <= 1;",
          "",
        ].join("\n"),
      );
      const bad = runTlcSpec(tlc, broken);
      expect(bad.ok).toBe(false);
      expect(bad.output).toMatch(/violated|atMostOnce/i);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
