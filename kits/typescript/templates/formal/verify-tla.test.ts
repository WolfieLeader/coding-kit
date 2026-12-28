import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  changedFilesSince,
  ensureTlaJar,
  specsToRun,
  evaluateTlaTsOutput,
  findTlaSpecs,
  resolveTlcCommand,
  runTlcSpec,
} from "./verify-tla.ts";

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

describe("Java models", () => {
  it("selects both sides of renames and untracked models, falling back on Git errors", () => {
    const dir = mkdtempSync(join(tmpdir(), "models-"));
    const git = (...args: string[]) =>
      execFileSync("git", args, {
        cwd: dir,
        stdio: "pipe",
        env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", EMAIL: "test" },
      });
    try {
      git("init", "-q", "-b", "main");
      writeFileSync(join(dir, "Orders.cfg"), "SPECIFICATION Spec");
      git("add", ".");
      git("commit", "-qm", "test: base");
      git("mv", "Orders.cfg", "Users.cfg");
      writeFileSync(join(dir, "Accounts.tla.ts"), "");
      const specs = ["Orders.tla", "Users.tla", "Accounts.tla.ts", "Other.tla"].map((file) => join(dir, file));
      expect(specsToRun(specs, changedFilesSince("main", dir))).toStrictEqual(specs.slice(0, 3));
      expect(changedFilesSince("missing", dir)).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("validates cached bytes, repairs corruption and rejects a mismatched download", async () => {
    const dir = mkdtempSync(join(tmpdir(), "model-"));
    try {
      const path = join(dir, "cache/tools.jar");
      const pin = {
        url: "https://example.com/tools.jar",
        sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
      };
      let calls = 0;
      const download = async () => new Response(++calls === 1 ? "abc" : "bad");
      expect(await ensureTlaJar(pin, path, download)).toBe(path);
      expect(await ensureTlaJar(pin, path, download)).toBe(path);
      expect(calls).toBe(1);
      writeFileSync(path, "corrupt");
      await expect(ensureTlaJar(pin, path, download)).rejects.toThrow(/checksum/i);
      expect(readFileSync(path, "utf8")).toBe("corrupt");
      await ensureTlaJar(pin, path, async () => new Response("abc"));
      expect(readFileSync(path, "utf8")).toBe("abc");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("runs every matching config and rejects orphans before selection", () => {
    const dir = mkdtempSync(join(tmpdir(), "model-"));
    try {
      for (const file of ["Order.tla", "Order.small.cfg", "Order.large.cfg", "Other.tla.ts"])
        writeFileSync(join(dir, file), "");
      const specs = findTlaSpecs(dir);
      const model = join(dir, "Order.tla");
      expect(specsToRun(specs, [join(dir, "Order.large.cfg")])).toStrictEqual([model]);
      expect(specsToRun(specs, [join(dir, "Other.tla.ts")])).toStrictEqual([join(dir, "Other.tla.ts")]);
      expect(specsToRun(specs, ["README.md"])).toStrictEqual([]);
      expect(specsToRun(specs, ["scripts/verify-tla.ts"])).toStrictEqual(specs);
      expect(specsToRun(specs, undefined)).toStrictEqual(specs);
      const result = runTlcSpec(
        { kind: "tlc", program: "sh", baseArgs: ["-c", 'echo "$@"; case "$*" in *large.cfg*) exit 1;; esac', "_"] },
        model,
      );
      expect(result.ok).toBe(false);
      expect(result.output).toMatch(/Order.large.cfg[\s\S]*Order.small.cfg/);
      writeFileSync(join(dir, "Unknown.cfg"), "");
      expect(() => findTlaSpecs(dir)).toThrow("Unknown.cfg");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
