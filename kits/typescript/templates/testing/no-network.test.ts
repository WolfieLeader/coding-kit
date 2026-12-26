import { describe, expect, it, vi } from "vitest";

import { installNoNetworkGuard, isLoopbackUrl } from "./no-network.setup.ts";

const ORIGINAL_FETCH = Symbol.for("coding-kit.no-network.originalFetch");

// `setupFiles` only imports the file, so the import above has to block by itself.
it("blocks fetch as soon as the file is imported", async () => {
  await expect(globalThis.fetch("https://api.invalid/v1/users")).rejects.toThrow(
    /Blocked outbound network call in unit test/,
  );
});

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

  // The import has put its own guard in place already.
  it.each([1, 2, 3])("lets a host through that a later call allows, after %i runs of the file", async (runs) => {
    const real = vi.fn<typeof fetch>(() => Promise.resolve(new Response("ok")));
    vi.stubGlobal("fetch", real);
    vi.stubGlobal(ORIGINAL_FETCH, undefined);
    try {
      // With `isolate: false`, Vitest runs a setup file again for each test file, and `globalThis` stays the same.
      for (let run = 1; run < runs; run += 1) {
        vi.resetModules();
        await import("./no-network.setup.ts");
      }
      vi.resetModules();
      const setup = await import("./no-network.setup.ts");
      const restore = setup.installNoNetworkGuard({ allowHosts: ["api.example.com"] });
      const answer = await globalThis.fetch("https://api.example.com/v1/users");
      await expect(answer.text()).resolves.toBe("ok");
      await expect(globalThis.fetch("https://other.example.com/")).rejects.toThrow(/Blocked outbound/);
      restore();
      await expect(globalThis.fetch("https://api.example.com/v1/users")).rejects.toThrow(/Blocked outbound/);
      expect(real).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
