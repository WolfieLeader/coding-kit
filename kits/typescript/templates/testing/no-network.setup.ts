/**
 * Copy-and-adapt Vitest setup file that refuses outbound non-loopback network calls in unit tests.
 *
 * Wire via `setupFiles: ["./tests/no-network.setup.ts"]` in `vitest.config.ts`: the last line turns it on.
 * Loopback hosts (`localhost`, `127.0.0.1`, `::1`, `[::1]`) stay permitted for local test servers.
 */

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function isLoopbackUrl(input: string | URL | Request): boolean {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  return URL.canParse(raw) && LOOPBACK_HOSTS.has(new URL(raw).hostname.toLowerCase());
}

const ORIGINAL_FETCH = Symbol.for("coding-kit.no-network.originalFetch");
const scope: typeof globalThis & { [ORIGINAL_FETCH]?: typeof fetch } = globalThis;

/**
 * From before the last line of this file, so that no guard asks another one. It stays on `globalThis`, because with
 * `isolate: false` this file runs again where an earlier run has put its guard in place.
 */
scope[ORIGINAL_FETCH] ??= globalThis.fetch;
const originalFetch = scope[ORIGINAL_FETCH];

/** Call it again in a test to let `allowHosts` through: `const restore = installNoNetworkGuard({ allowHosts: […] })`. */
export function installNoNetworkGuard(options: { readonly allowHosts?: readonly string[] } = {}): () => void {
  const previousFetch = globalThis.fetch;
  const extraAllowed = new Set((options.allowHosts ?? []).map((h) => h.toLowerCase()));

  const guardedFetch: typeof fetch = (input, init) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const host = URL.canParse(raw) ? new URL(raw).hostname.toLowerCase() : "";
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
    globalThis.fetch = previousFetch;
  };
}

installNoNetworkGuard();
