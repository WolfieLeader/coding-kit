import { describe, expect, it } from "vitest";

import { createTrustedProxyMatcher, extractClientIp } from "../client-ip.ts";

describe("client-ip", () => {
  const isTrustedProxy = createTrustedProxyMatcher(["10.0.0.0/8", "127.0.0.1", "::1"]);

  it("ignores X-Forwarded-For completely when remoteAddress is not a trusted proxy", () => {
    expect(
      extractClientIp({
        remoteAddress: "198.51.100.25",
        xForwardedFor: "203.0.113.1, 10.0.0.5",
        isTrustedProxy,
      }),
    ).toBe("198.51.100.25");
  });

  it("defeats client-spoofed left-hand X-Forwarded-For entries by walking right-to-left", () => {
    expect(
      extractClientIp({
        remoteAddress: "10.0.0.10",
        xForwardedFor: "1.2.3.4, 198.51.100.42",
        isTrustedProxy,
      }),
    ).toBe("198.51.100.42");
  });

  it("walks across multiple trusted proxies to find the first untrusted client IP", () => {
    expect(
      extractClientIp({
        remoteAddress: "::ffff:10.0.0.2",
        xForwardedFor: ["1.1.1.1, 203.0.113.77", "10.1.2.3, 127.0.0.1"],
        isTrustedProxy,
      }),
    ).toBe("203.0.113.77");
  });

  it("fails closed when a malformed entry appears in X-Forwarded-For", () => {
    expect(
      extractClientIp({
        remoteAddress: "10.0.0.1",
        xForwardedFor: "198.51.100.1, not-an-ip, 10.0.0.2",
        isTrustedProxy,
      }),
    ).toBe("10.0.0.2");
  });

  it("returns null for missing or invalid remoteAddress and falls back to remoteAddress without XFF", () => {
    expect(extractClientIp({ remoteAddress: undefined, isTrustedProxy })).toBeNull();
    expect(extractClientIp({ remoteAddress: "garbage", isTrustedProxy })).toBeNull();
    expect(extractClientIp({ remoteAddress: "10.0.0.9", isTrustedProxy })).toBe("10.0.0.9");
  });

  it("validates trusted proxy configuration inputs", () => {
    expect(() => createTrustedProxyMatcher(["not-an-ip"])).toThrow(RangeError);
    expect(() => createTrustedProxyMatcher(["10.0.0.0/99"])).toThrow(RangeError);
  });
});
