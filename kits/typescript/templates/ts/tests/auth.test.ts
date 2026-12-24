import { scrypt } from "node:crypto";

import { describe, expect, it } from "vitest";

import { constantTimeEqual, hashPassword, scryptMaxMemFor, verifyPassword } from "../../setups/auth.ts";

describe("auth setup primitives", () => {
  it("hashes and verifies passwords with explicit bounded scrypt cost params", async () => {
    const hash = await hashPassword("correct-horse-battery-staple");
    expect(hash.startsWith("scrypt$16384$8$5$")).toBe(true);
    expect(await verifyPassword("correct-horse-battery-staple", hash)).toBe(true);
    expect(await verifyPassword("wrong-password", hash)).toBe(false);

    // Reject tampered cost parameters (must not silently fall back to defaults).
    const parts = hash.split("$");
    const tampered = `scrypt$999999$0$0$${parts[4] ?? ""}$${parts[5] ?? ""}`;
    expect(await verifyPassword("correct-horse-battery-staple", tampered)).toBe(false);
    const downgraded = `scrypt$16384$8$1$${parts[4] ?? ""}$${parts[5] ?? ""}`;
    expect(await verifyPassword("correct-horse-battery-staple", downgraded)).toBe(false);

    // High-cost N=131072, r=8 hashes require >64 MiB and must verify cleanly via dynamic maxmem.
    expect(scryptMaxMemFor(131_072, 8)).toBe(256 * 1024 * 1024);
    const highCostSalt = Buffer.alloc(16, 7);
    const highCostDigest = await new Promise<Buffer>((resolve, reject) => {
      scrypt("pw", highCostSalt, 64, { N: 131_072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 }, (err, key) => {
        if (err !== null) reject(err);
        else resolve(key);
      });
    });
    const highCostHash = `scrypt$131072$8$1$${highCostSalt.toString("base64url")}$${highCostDigest.toString("base64url")}`;
    expect(await verifyPassword("pw", highCostHash)).toBe(true);
    expect(await verifyPassword("wrong", highCostHash)).toBe(false);
  }, 30_000);

  it("does the work of a check when there is no such user", async () => {
    const started = process.cpuUsage();
    expect(await verifyPassword("any-password", undefined)).toBe(false);
    expect(process.cpuUsage(started).user).toBeGreaterThan(5_000);
  });

  it("compares tokens in constant time", () => {
    expect(constantTimeEqual("tok_abc", "tok_abc")).toBe(true);
    expect(constantTimeEqual("tok_abc", "tok_abd")).toBe(false);
    expect(constantTimeEqual("tok_abc", "tok_abcd")).toBe(false);
    // An unset secret must not let an empty token in.
    expect(constantTimeEqual("", "")).toBe(false);
  });
});
