import { describe, expect, it } from "vitest";

import { installNoNetworkGuard, isLoopbackUrl } from "./no-network.setup.ts";

describe("no-network unit test guard", () => {
  it("recognizes loopback URLs and rejects external hosts", () => {
    expect(isLoopbackUrl("http://127.0.0.1:8080/health")).toBe(true);
    expect(isLoopbackUrl("http://localhost:3000/api")).toBe(true);
    expect(isLoopbackUrl("http://[::1]:5432/")).toBe(true);
    expect(isLoopbackUrl("https://api.example.com/v1/users")).toBe(false);
    expect(isLoopbackUrl("not-a-url")).toBe(false);
  });

  it("blocks non-loopback fetch calls and restores original fetch on teardown", async () => {
    const original = globalThis.fetch;
    const restore = installNoNetworkGuard();
    try {
      await expect(globalThis.fetch("https://api.example.com/v1/users")).rejects.toThrow(
        /Blocked outbound network call in unit test/,
      );
    } finally {
      restore();
    }
    expect(globalThis.fetch).toBe(original);
  });
});
