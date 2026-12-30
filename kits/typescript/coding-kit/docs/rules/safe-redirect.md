# safe-redirect

Redirect only to a path you wrote, or to a target you checked against a list.

**Severity:** 🟠 High · **Stack:** Security, Hono, Astro, Vue & Nuxt, Svelte & SvelteKit · **Runs:** Prod only

## Why

A redirect to a value from the request sends your users to any site an attacker puts in the link, with your address in front. The rule also reports names that say the value was handed on, such as `next` and `returnTo`.

## ❌ Bad

```ts
window.location.href = returnTo;
```

A path that starts with `//` is another site.

```ts
c.redirect("//evil.example/phish");
```

The path of `https://example.com//evil.example` is `//evil.example`. Use `url.href` after the check, or turn a path that starts with `//` away.

```ts
const url = new URL(c.req.query("next") ?? "/", SITE);
if (url.origin === SITE) c.redirect(url.pathname);
```

A slash at the start proves nothing. A browser drops the tab of `/<tab>/evil.example`, and reads `/\evil.example` as `//evil.example`. Parse the text and compare the `origin`.

```ts
function safePath(next: string) {
  return next.startsWith("/") && !next.startsWith("//") ? next : "/";
}
c.redirect(safePath(c.req.query("next") ?? "/"));
```

In Hono, `c.redirect` is not the only way to send a `Location`.

```ts
c.body(null, 302, { Location: next });
```

Nuxt and SvelteKit 3 refuse another site, until `external: true` lets any through. h3's `sendRedirect` never checks.

```ts
await navigateTo(useRoute().query.next, { external: true });
```

```ts
export default defineEventHandler((event) => sendRedirect(event, getQuery(event).next));
```

```ts
import { redirect } from "@sveltejs/kit";

export const load = ({ url }) => redirect(303, url.searchParams.get("next"), { external: true });
```

## ✅ Good

```ts
res.redirect(302, "/home");
```

```ts
if (!ALLOWED_PATHS.has(returnTo)) {
  throw new Error("Unknown path");
}
window.location.href = returnTo;
```

```ts
const url = new URL(c.req.query("next") ?? "/", SITE);
if (url.origin === SITE) c.redirect(url.href);
```

```ts
await navigateTo(useRoute().query.next);
```

```ts
import { redirect } from "@sveltejs/kit";

export const load = ({ url }) => redirect(303, url.searchParams.get("next"), { external: ["https://pay.example.com"] });
```

## Details

**SvelteKit 2 refuses nothing.** Its `redirect(303, next)` goes to any site, and has no `external`. The rule can't see which version runs, so it reads SvelteKit's `redirect` only with `external: true`. Until you move to SvelteKit 3, check the target yourself.

Refuse a redirect to a site someone else may pick: a value from the request, or a name that says it was handed on (`next`, `returnTo`). It reads `Location` headers, also those of Hono's `c.body`, `c.newResponse`, `c.text`, `c.html` and `c.json` with a 3xx status, `window.location` with its `host`, `hostname` and `protocol`, `Astro.redirect`, and the `redirect` of Hono, Express, Next.js, TanStack Router, React Router and Remix. A target that was checked against a list first passes, and so does a URL whose `origin` was compared with yours. A check or a helper named for it counts: `if (isSafePath(next))`, `sameSitePath(next)`. When the function is in the same file, the rule runs it on addresses of another site, and reports the redirect when one gets through. For a page it also tries `javascript:` and `data:` addresses, which a browser runs. A helper in the same file that takes too long, or does more than look at its text, counts only when it asks a list (`PAGES.has(page)`) or compares a host. One from another file counts by its name. `isValidUrl(next)` doesn't: a well-formed address can be anybody's. The request's own `Host` header passes, because a link can't change what a visitor's browser sends there. Its path alone doesn't: `https://your-site//evil.com` has the path `//evil.com`, so write `${url.origin}${url.pathname}`. In a browser, a check of the `host` alone is not enough: `javascript://your-host/%0aalert(1)` has the right one and runs code. Compare the `origin`, or the `protocol` too. The rule reads the functions of the same file, so an address that they build on a fixed start passes. A fixed start is `https://host/` or `https://host:8443/`, `./`, `?`, `#`, `mailto:` or `tel:`.
