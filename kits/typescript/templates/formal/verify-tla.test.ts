import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
      expect(findTlaSpecs(dir).map((p) => p.split("/").pop())).toStrictEqual(["a.tla.ts", "z.tla"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("fails tla-ts runs when any exported function is skipped despite exit code 0", () => {
    expect(evaluateTlaTsOutput(0, "Checked 42 distinct states. No errors.")).toStrictEqual({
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

      // Mutant-kill gate: prove every safety guard is actually tested by a non-tautological invariant.
      const leaseSrc = readFileSync(join(formalDir, "lease-lock.tla.ts"), "utf8");
      const noFenceLease = leaseSrc.replace(
        "if (tok < storageMaxToken) {",
        "if (false && tok < storageMaxToken) {",
      );
      expect(noFenceLease).not.toBe(leaseSrc);
      const leaseMutant = join(dir, "lease-no-fence.tla.ts");
      writeFileSync(leaseMutant, noFenceLease);
      const leaseMutantRes = runTlcSpec(tlc, leaseMutant);
      expect(leaseMutantRes.ok, "removing fence guard must fail lease-lock.tla.ts").toBe(false);

      const queueSrc = readFileSync(join(formalDir, "idempotent-queue.tla.ts"), "utf8");
      const noProviderDedup = queueSrc.replace(
        "if (!providerChargedForJobKey) {",
        "if (true || !providerChargedForJobKey) {",
      );
      expect(noProviderDedup).not.toBe(queueSrc);
      const queueMutant = join(dir, "queue-no-dedup.tla.ts");
      writeFileSync(queueMutant, noProviderDedup);
      const queueMutantRes = runTlcSpec(tlc, queueMutant);
      expect(queueMutantRes.ok, "removing provider idempotency key must fail idempotent-queue.tla.ts").toBe(false);

      const noReleaseTokenCheck = queueSrc.replace(
        'if (storeStatus === "leased" && storeToken === tok) {',
        'if (storeStatus === "leased") {',
      );
      expect(noReleaseTokenCheck).not.toBe(queueSrc);
      const releaseMutant = join(dir, "queue-no-release-token.tla.ts");
      writeFileSync(releaseMutant, noReleaseTokenCheck);
      const releaseMutantRes = runTlcSpec(tlc, releaseMutant);
      expect(releaseMutantRes.ok, "removing token check in release must fail idempotent-queue.tla.ts").toBe(false);

      const noCommitTokenCheck = queueSrc.replace(
        'if (storeStatus === "leased" && !leaseExpired && storeToken === tok) {',
        'if (storeStatus === "leased" && !leaseExpired) {',
      );
      expect(noCommitTokenCheck).not.toBe(queueSrc);
      const commitTokenMutant = join(dir, "queue-no-commit-token.tla.ts");
      writeFileSync(commitTokenMutant, noCommitTokenCheck);
      expect(
        runTlcSpec(tlc, commitTokenMutant).ok,
        "removing token check in commit must fail idempotent-queue.tla.ts",
      ).toBe(false);

      const claimIgnoresCompleted = queueSrc.replace('if (storeStatus === "completed") return;', "");
      expect(claimIgnoresCompleted).not.toBe(queueSrc);
      const claimCompletedMutant = join(dir, "queue-claim-ignores-completed.tla.ts");
      writeFileSync(claimCompletedMutant, claimIgnoresCompleted);
      expect(
        runTlcSpec(tlc, claimCompletedMutant).ok,
        "claiming after completion must fail idempotent-queue.tla.ts",
      ).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    // Spawns 8 tla-ts subprocesses (2 clean specs + 1 planted spec + 5 mutant kills) under parallel CI load.
  }, 30_000);
});
