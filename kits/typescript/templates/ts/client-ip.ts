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

/** One text for each address, however it is written: `2001:0db8::0001` is `2001:db8::1`. A zone stays. */
function toKey(address: string): string {
  return isIP(address) === 4 ? address : `${ipv6Groups(address).join(":")}${/%.*/.exec(address)?.[0] ?? ""}`;
}

/** The bits of a normalized address as one number: 32 for IPv4, and 128 for IPv6. */
function toBits(address: string): bigint {
  return isIP(address) === 4
    ? address.split(".").reduce((bits, octet) => bits * 256n + BigInt(octet), 0n)
    : ipv6Groups(address).reduce((bits, group) => bits * 65_536n + BigInt(`0x${group}`), 0n);
}

/**
 * Builds a matcher for exact IPv4/IPv6 addresses and CIDR ranges, such as `10.0.0.0/8` and `2400:cb00::/32`. A range
 * holds addresses of its own family alone, so `::/0` has no IPv4 address in it.
 */
export function createTrustedProxyMatcher(entries: readonly string[]): TrustedProxyMatcher {
  const exact = new Set<string>();
  const ranges: { readonly family: number; readonly network: bigint; readonly hostBits: bigint }[] = [];

  for (const entry of entries) {
    const slash = entry.indexOf("/");
    const base = slash === -1 ? entry : entry.slice(0, slash);
    const address = normalizeIp(base);
    if (address === null) {
      throw new RangeError(`Invalid trusted proxy IP: ${JSON.stringify(entry)}`);
    }
    if (slash === -1) {
      exact.add(toKey(address));
      continue;
    }

    const family = isIP(address);
    const size = family === 4 ? 32 : 128;
    const length = entry.slice(slash + 1).trim();
    // The first 96 bits of an IPv4-mapped range, such as `::ffff:10.0.0.0/104`, are the same in all of them.
    const mappedBits = isIP(base.trim()) === 6 && family === 4 ? 96 : 0;
    const prefix = Number(length) - mappedBits;
    if (!/^\d+$/.test(length) || prefix < 0 || prefix > size) {
      throw new RangeError(`Invalid trusted proxy CIDR: ${JSON.stringify(entry)}`);
    }
    const hostBits = BigInt(size - prefix);
    ranges.push({ family, network: toBits(address) >> hostBits, hostBits });
  }

  return (ip: string): boolean => {
    const address = normalizeIp(ip);
    if (address === null) {
      return false;
    }
    if (exact.has(toKey(address))) {
      return true;
    }
    const family = isIP(address);
    const bits = toBits(address);
    return ranges.some((range) => range.family === family && bits >> range.hostBits === range.network);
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
