import { isIP } from "node:net";

export type TrustedProxyMatcher = (ip: string) => boolean;

export type ClientIpInput = {
  readonly remoteAddress: string | undefined;
  readonly xForwardedFor?: string | readonly string[] | undefined;
  readonly isTrustedProxy?: TrustedProxyMatcher;
};

function normalizeIp(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const unmapped = trimmed.toLowerCase().startsWith("::ffff:")
    ? trimmed.slice("::ffff:".length)
    : trimmed;
  return isIP(unmapped) !== 0 ? unmapped : null;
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
    acc = (acc * 256) + octet;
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
    return ipv4Cidrs.some((cidr) => ((ipInt & cidr.mask) >>> 0) === cidr.network);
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

  const headerValue =
    typeof input.xForwardedFor === "string"
      ? input.xForwardedFor
      : input.xForwardedFor?.join(",");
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
