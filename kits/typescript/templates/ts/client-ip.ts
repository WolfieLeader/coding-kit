import { isIP } from "node:net";

export type TrustedProxyMatcher = (ip: string) => boolean;

export type ClientIpInput = {
  readonly remoteAddress: string | undefined;
  readonly xForwardedFor?: string | readonly string[] | undefined;
  readonly isTrustedProxy?: TrustedProxyMatcher;
};

/** The 8 groups of an IPv6 address, in hexadecimal and with no zone (`%eth0`). */
function ipv6Groups(address: string): string[] {
  // A URL holds the one short form of an address.
  const short = new URL(`https://[${address.replace(/%.*/, "")}]`).hostname.slice(1, -1);
  const [left = [], right = []] = short.split("::").map((side) => (side === "" ? [] : side.split(":")));
  return [...left, ...Array.from({ length: 8 - left.length - right.length }, () => "0"), ...right];
}

/** Reads an IPv4-mapped address, `::ffff:192.0.2.1` or `::ffff:c000:201`, as the IPv4 address. */
function normalizeIp(raw: string): string | null {
  const address = raw.trim();
  if (isIP(address) !== 6) {
    return isIP(address) === 4 ? address : null;
  }
  const groups = ipv6Groups(address);
  if (groups.slice(0, 6).join(":") !== "0:0:0:0:0:ffff") {
    return address;
  }
  return groups
    .slice(6)
    .map((group) => Number.parseInt(group, 16))
    .flatMap((pair) => [pair >> 8, pair & 255])
    .join(".");
}

function parseIpv4ToUint32(ip: string): number | null {
  if (isIP(ip) !== 4) {
    return null;
  }
  const parts = ip.split(".");
  if (parts.length !== 4) {
    return null;
  }
  let acc = 0;
  for (const part of parts) {
    const octet = Number(part);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) {
      return null;
    }
    acc = acc * 256 + octet;
  }
  return acc >>> 0;
}

/**
 * Builds a matcher for exact IPv4/IPv6 addresses and IPv4 CIDR ranges (e.g. `10.0.0.0/8`).
 */
export function createTrustedProxyMatcher(entries: readonly string[]): TrustedProxyMatcher {
  const exact = new Set<string>();
  const ipv4Cidrs: { readonly network: number; readonly mask: number }[] = [];

  for (const entry of entries) {
    const slash = entry.indexOf("/");
    if (slash === -1) {
      const normalized = normalizeIp(entry);
      if (normalized === null) {
        throw new RangeError(`Invalid trusted proxy IP: ${JSON.stringify(entry)}`);
      }
      exact.add(normalized.toLowerCase());
      continue;
    }

    const base = entry.slice(0, slash).trim();
    const prefixStr = entry.slice(slash + 1).trim();
    const ipInt = parseIpv4ToUint32(base);
    const prefix = Number(prefixStr);
    if (ipInt === null || !/^\d+$/.test(prefixStr) || prefix < 0 || prefix > 32) {
      throw new RangeError(`Invalid trusted proxy IPv4 CIDR: ${JSON.stringify(entry)}`);
    }
    const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
    ipv4Cidrs.push({ network: (ipInt & mask) >>> 0, mask });
  }

  return (ip: string): boolean => {
    const normalized = normalizeIp(ip);
    if (normalized === null) {
      return false;
    }
    if (exact.has(normalized.toLowerCase())) {
      return true;
    }
    const ipInt = parseIpv4ToUint32(normalized);
    if (ipInt === null) {
      return false;
    }
    return ipv4Cidrs.some((cidr) => (ipInt & cidr.mask) >>> 0 === cidr.network);
  };
}

/**
 * Extracts the client IP walking `X-Forwarded-For` right-to-left across trusted proxies only.
 * Client-spoofed left-hand entries are ignored, and malformed entries fail closed.
 */
export function extractClientIp(input: ClientIpInput): string | null {
  if (input.remoteAddress === undefined) {
    return null;
  }
  const remote = normalizeIp(input.remoteAddress);
  if (remote === null) {
    return null;
  }

  const isTrusted = input.isTrustedProxy ?? (() => false);
  if (!isTrusted(remote)) {
    return remote;
  }

  const headerValue = typeof input.xForwardedFor === "string" ? input.xForwardedFor : input.xForwardedFor?.join(",");
  if (headerValue === undefined || headerValue.trim().length === 0) {
    return remote;
  }

  const hops = headerValue.split(",");
  let lastValid = remote;

  for (let i = hops.length - 1; i >= 0; i -= 1) {
    const rawHop = hops[i];
    if (rawHop === undefined) {
      continue;
    }
    const hop = normalizeIp(rawHop);
    if (hop === null) {
      // Fail closed on malformed entries rather than trusting attacker-controlled prefixes.
      return lastValid;
    }
    if (!isTrusted(hop)) {
      return hop;
    }
    lastValid = hop;
  }

  return lastValid;
}

/**
 * The key to count an address's requests under: an IPv4 address as it is, and the /64 network of an IPv6 one. One
 * customer gets a /64 at least, so by whole address a client has 2^64 keys. Many get a /56, which is 256 of these:
 * limit sign-in by account too. An IPv4-mapped address, `::ffff:192.0.2.1`, counts as the IPv4 address.
 */
export function rateLimitKey(ip: string): string {
  const address = normalizeIp(ip);
  if (address === null) {
    throw new RangeError(`Invalid IP: ${JSON.stringify(ip)}`);
  }
  return isIP(address) === 4 ? address : `${ipv6Groups(address).slice(0, 4).join(":")}::/64`;
}
