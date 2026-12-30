import { describe, expect, it } from "vitest";

import { createTrustedProxyMatcher, extractClientIp, rateLimitKey } from "../client-ip.ts";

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

  it("reads an IPv4 address inside an IPv6 one, in dots or in hexadecimal, as the IPv4 address", () => {
    for (const client of ["::ffff:198.51.100.25", "::ffff:c633:6419", "0:0:0:0:0:FFFF:C633:6419"]) {
      expect(extractClientIp({ remoteAddress: client })).toBe("198.51.100.25");
      expect(extractClientIp({ remoteAddress: "::ffff:0a00:0001", xForwardedFor: client, isTrustedProxy })).toBe(
        "198.51.100.25",
      );
    }
  });

  it("validates trusted proxy configuration inputs", () => {
    expect(() => createTrustedProxyMatcher(["not-an-ip"])).toThrow(RangeError);
    expect(() => createTrustedProxyMatcher(["10.0.0.0/99"])).toThrow(RangeError);
  });

  it.each([
    ["2400:cb00::/32", "2400:cb00:ffff::1", "2400:cb01::1"],
    ["2400:CB00:0:0::/33", "2400:cb00:7fff::1", "2400:cb00:8000::1"],
    ["2001:db8::1/128", "2001:db8:0::1", "2001:db8::2"],
    ["fe80::/10", "fe80::1%eth0", "fec0::1"],
    ["::/0", "2001:db8::1", "10.0.0.1"],
    ["0.0.0.0/0", "10.0.0.1", "2001:db8::1"],
    ["10.0.0.5/31", "10.0.0.4", "10.0.0.6"],
    ["::ffff:10.0.0.0/104", "10.255.0.1", "11.0.0.1"],
    ["10.0.0.0/8", "::ffff:10.1.2.3", "::ffff:11.0.0.1"],
    // The first bits are the same in both families.
    ["::/8", "::1", "0.0.0.1"],
  ])("trusts %s for %s, and not for %s", (range, inside, outside) => {
    const isTrusted = createTrustedProxyMatcher([range]);
    expect(isTrusted(inside)).toBe(true);
    expect(isTrusted(outside)).toBe(false);
  });

  it("reads one trusted address however it is written", () => {
    const isTrusted = createTrustedProxyMatcher(["2001:db8::1", "fe80::1%eth0"]);
    for (const same of ["2001:0db8::0001", "2001:DB8:0:0:0:0:0:1", "2001:db8::0.0.0.1", "fe80:0::1%eth0"]) {
      expect(isTrusted(same)).toBe(true);
    }
    for (const other of ["2001:db8::2", "fe80::1%eth1", "fe80::1"]) expect(isTrusted(other)).toBe(false);
  });

  it.each(["2400:cb00::/129", "::/-1", "::/", "::/1.5", "::ffff:10.0.0.0/8", "10.0.0.0/33", "example/8"])(
    "refuses the range %s",
    (range) => {
      expect(() => createTrustedProxyMatcher([range])).toThrow(RangeError);
    },
  );

  it("counts every address of an IPv6 /64 under one key, and the next /64 under another", () => {
    const key = "2001:db8:0:1::/64";
    expect(rateLimitKey("2001:db8:0:1::1")).toBe(key);
    expect(rateLimitKey("2001:0DB8:0000:0001:ffff:ffff:ffff:ffff")).toBe(key);
    expect(rateLimitKey(" 2001:db8::1:0:0:192.0.2.1 ")).toBe(key);
    expect(rateLimitKey("2001:db8:0:2::1")).toBe("2001:db8:0:2::/64");
    expect(rateLimitKey("::1")).toBe("0:0:0:0::/64");
    expect(rateLimitKey("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
  });

  it("keeps an IPv4 address whole, also inside an IPv6 one, and refuses what is no address", () => {
    expect(rateLimitKey("198.51.100.25")).toBe("198.51.100.25");
    expect(rateLimitKey("::ffff:198.51.100.25")).toBe("198.51.100.25");
    expect(rateLimitKey("0:0:0:0:0:FFFF:c633:6419")).toBe("198.51.100.25");
    expect(() => rateLimitKey("example.com")).toThrow(RangeError);
    expect(() => rateLimitKey("")).toThrow(RangeError);
  });
});
