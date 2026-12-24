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

  // Each of these starts tla-ts once or twice, which takes seconds on a busy machine.
  describe("with tla-ts", { timeout: 30_000 }, () => {
    const formalDir = dirname(fileURLToPath(import.meta.url));

    /** Checks `source` as a spec of its own. */
    function check(source: string): { readonly ok: boolean; readonly output: string } {
      const tlc = resolveTlcCommand();
      if (tlc?.kind !== "tla-ts") throw new Error("tla-ts is not installed");
      const dir = mkdtempSync(join(tmpdir(), "coding-kit-tla-spec-"));
      try {
        writeFileSync(join(dir, "spec.tla.ts"), source);
        return runTlcSpec(tlc, join(dir, "spec.tla.ts"));
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }

    it.each(["lease-lock.tla.ts", "idempotent-queue.tla.ts"])("finds nothing wrong in %s", (spec) => {
      const result = check(readFileSync(join(formalDir, spec), "utf8"));
      expect(result.ok, result.output).toBe(true);
    });

    it("catches a planted invariant violation", () => {
      const result = check(
        [
          "let completed = 0;",
          "export const finish = () => { completed += 1; };",
          "export const atMostOnce = () => completed <= 1;",
          "",
        ].join("\n"),
      );
      expect(result.ok).toBe(false);
      expect(result.output).toMatch(/violated|atMostOnce/i);
    });

    // Every guard is held by an invariant that can fail: without the guard, the check does.
    it.each([
      {
        guard: "the fence",
        spec: "lease-lock.tla.ts",
        from: "if (tok < storageMaxToken) {",
        to: "if (false && tok < storageMaxToken) {",
      },
      {
        guard: "the provider's idempotency key",
        spec: "idempotent-queue.tla.ts",
        from: "if (!providerChargedForJobKey) {",
        to: "if (true || !providerChargedForJobKey) {",
      },
      {
        guard: "the token check in release",
        spec: "idempotent-queue.tla.ts",
        from: 'if (storeStatus === "leased" && storeToken === tok) {',
        to: 'if (storeStatus === "leased") {',
      },
      {
        guard: "the token check in commit",
        spec: "idempotent-queue.tla.ts",
        from: 'if (storeStatus === "leased" && !leaseExpired && storeToken === tok) {',
        to: 'if (storeStatus === "leased" && !leaseExpired) {',
      },
      {
        guard: "the stop after completion",
        spec: "idempotent-queue.tla.ts",
        from: 'if (storeStatus === "completed") return;',
        to: "",
      },
    ])("fails $spec without $guard", ({ spec, from, to }) => {
      const source = readFileSync(join(formalDir, spec), "utf8");
      expect(source).toContain(from);
      expect(check(source.replace(from, to)).ok).toBe(false);
    });
  });
});
