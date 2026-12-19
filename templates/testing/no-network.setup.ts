/**
 * Copy-and-adapt Vitest setup file that refuses outbound non-loopback network calls in unit tests.
 *
 * Wire via `setupFiles: ["./tests/no-network.setup.ts"]` in `vitest.config.ts`.
 * Loopback hosts (`localhost`, `127.0.0.1`, `::1`, `[::1]`) stay permitted for local test servers.
 */

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function isLoopbackUrl(input: string | URL | Request): boolean {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  try {
    const parsed = new URL(raw);
    return LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function installNoNetworkGuard(options: { readonly allowHosts?: readonly string[] } = {}): () => void {
  const originalFetch = globalThis.fetch;
  const extraAllowed = new Set((options.allowHosts ?? []).map((h) => h.toLowerCase()));

  const guardedFetch: typeof fetch = (input, init) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    let host = "";
    try {
      host = new URL(raw).hostname.toLowerCase();
    } catch {
      host = "";
    }
    if (!LOOPBACK_HOSTS.has(host) && !extraAllowed.has(host)) {
      return Promise.reject(
        new Error(
          `Blocked outbound network call in unit test: ${raw}. Mock the HTTP boundary (MSW / Effect TestLayer) or move to an integration suite.`,
        ),
      );
    }
    return originalFetch(input, init);
  };

  globalThis.fetch = guardedFetch;
  return () => {
    globalThis.fetch = originalFetch;
  };
}
