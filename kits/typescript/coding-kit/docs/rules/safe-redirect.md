# safe-redirect

Redirect only to a path you wrote, or to a target you checked against a list.

**Stack:** Security, Hono, Astro · **Runs:** Prod only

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

## Details

Refuse a redirect to a site someone else may pick: a value from the request, or a name that says it was handed on (`next`, `returnTo`). `Astro.redirect` and `context.redirect` included. A target that was checked against a list first passes, and so does a URL whose `origin` or `host` was compared with yours.
