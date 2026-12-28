# safe-redirect

Redirect only to a path you wrote, or to a target you checked against a list.

**Severity:** 🟠 High · **Stack:** Security, Hono, Astro · **Runs:** Prod only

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

## Details

Refuse a redirect to a site someone else may pick: a value from the request, or a name that says it was handed on (`next`, `returnTo`). It reads `Location` headers, also those of Hono's `c.body`, `c.newResponse`, `c.text`, `c.html` and `c.json` with a 3xx status, `window.location`, `Astro.redirect`, and the `redirect` of Hono, Express, Next.js, TanStack Router, React Router and Remix. A target that was checked against a list first passes, and so does a URL whose `origin` was compared with yours. A check or a helper named for it counts: `if (isSafePath(next))`, `sameSitePath(next)`. When the function is in the same file, the rule runs it on addresses of another site, and reports the redirect when one gets through. For a page it also tries `javascript:` and `data:` addresses, which a browser runs. A helper that takes too long, or does more than look at its text, counts by its name. `isValidUrl(next)` doesn't: a well-formed address can be anybody's. The request's own `Host` header passes, because a link can't change what a visitor's browser sends there. Its path alone doesn't: `https://your-site//evil.com` has the path `//evil.com`, so write `${url.origin}${url.pathname}`. In a browser, a check of the `host` alone is not enough: `javascript://your-host/%0aalert(1)` has the right one and runs code. Compare the `origin`, or the `protocol` too. The rule reads the functions of the same file, so an address that they build on a fixed start passes. A fixed start is `https://host/` or `https://host:8443/`, `./`, `?`, `#`, `mailto:` or `tel:`.
