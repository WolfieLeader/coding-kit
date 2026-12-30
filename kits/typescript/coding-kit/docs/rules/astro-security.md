# astro-security

Check the user in the route, not by its path in middleware, and keep Astro's CSRF check on.

**Severity:** 🟠 High · **Stack:** Astro · **Runs:** Astro (prod)

## Why

Four Astro advisories got past a path check in middleware with an encoded or rewritten path. With `checkOrigin: false`, a form on any site can post to yours with the visitor's cookies.

## ❌ Bad

```ts
// src/middleware.ts
export function onRequest(context, next) {
  if (context.url.pathname.startsWith("/admin") && !context.locals.user) {
    return context.redirect("/login");
  }
  return next();
}
```

```ts
// astro.config.ts
export default { security: { checkOrigin: false } };
```

## ✅ Good

```ts
// src/middleware.ts
export async function onRequest(context, next) {
  context.locals.user = await getUser(context.cookies);
  return next();
}
```

```ts
// astro.config.ts
export default { security: { checkOrigin: true } };
```

## Details

Refuse middleware that decides access by matching `url.pathname` (Astro's docs say not to; four advisories bypassed it), `security.checkOrigin: false`, and an entry of `security.allowedDomains` with no `hostname` in `astro.config`: `{}` and `{ protocol: "https" }` let every host in. It follows a function by its name, the ones that `sequence(…)` runs, and a path in a variable.
