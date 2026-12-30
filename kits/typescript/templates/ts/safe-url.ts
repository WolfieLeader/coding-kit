import { AppError } from "./errors.ts";

/**
 * Parses an address that somebody sent, and returns it only when it is `https` and its host is in `hosts`
 * (`api.example.com`, or `api.example.com:8443` for another port). Anything else throws a 400.
 *
 * A server can still answer with a redirect to another place, so send the request with `redirect: "error"`:
 * `fetch(safeUrl(input, HOSTS), { redirect: "error", signal: AbortSignal.timeout(5_000) })`.
 */
export function safeUrl(input: string | null | undefined, hosts: readonly string[]): URL {
  const url = URL.parse(input ?? "");
  // `host` has the port, unless it is the usual one. `https://api.example.com@evil.example` has the host `evil.example`.
  const isListed = hosts.some((host) => host.toLowerCase() === url?.host);
  if (url?.protocol === "https:" && isListed && url.username === "" && url.password === "") return url;
  throw new AppError({ code: "BAD_REQUEST", message: "The host of an outbound URL is not on the list" });
}

/** A site that nobody can own (RFC 2606), so an address that leaves it is another site's. */
const OWN_SITE = "https://site.invalid";

/**
 * The part of `next` after the host, when `next` is a page of this site, and `home` when it isn't. It reads the text as
 * a browser does, to which `/\evil.example`, `/<tab>/evil.example` and `/.//evil.example` are other sites.
 */
export function safeRedirectPath(next: string | null | undefined, home = "/"): string {
  if (next?.startsWith("/") !== true) return home;
  const url = URL.parse(next, OWN_SITE);
  if (url?.origin !== OWN_SITE || url.pathname.startsWith("//")) return home;
  return `${url.pathname}${url.search}${url.hash}`;
}
