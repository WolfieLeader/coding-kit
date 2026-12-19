import { describe, expect, it } from "vitest";
import { constantTimeEqual, hashPassword, verifyPassword } from "../../setups/auth.ts";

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
  });

  it("compares tokens in constant time", () => {
    expect(constantTimeEqual("tok_abc", "tok_abc")).toBe(true);
    expect(constantTimeEqual("tok_abc", "tok_abd")).toBe(false);
    expect(constantTimeEqual("tok_abc", "tok_abcd")).toBe(false);
  });
});
