# no-public-cache-with-cookie

Don't let a shared cache keep an answer that was made for one visitor.

**Severity:** 🟠 High · **Stack:** Security, Services · **Runs:** Prod only

## Why

A cache between you and your visitors looks at the address alone. With `public`, it keeps the page of the first visitor and gives it to the next one, name and orders included. With a value from `X-Forwarded-Host`, a stranger can put their own address into the page that everyone gets.

## ❌ Bad

```ts
app.get("/me", async (c) => {
  const user = await load(getCookie(c, "session"));
  c.header("Cache-Control", "public, max-age=300");
  return c.json(user);
});
```

## ✅ Good

```ts
app.get("/me", async (c) => {
  const user = await load(getCookie(c, "session"));
  c.header("Cache-Control", "private, no-store");
  return c.json(user);
});
```

```ts
app.get("/prices", async (c) => {
  c.header("Cache-Control", "public, max-age=300");
  return c.json(await prices());
});
```

## Details

Reports `public` or `s-maxage` in `Cache-Control`, and any time to keep the answer in `CDN-Cache-Control`, `Cloudflare-CDN-Cache-Control` or `Surrogate-Control`, which only a shared cache reads, in a function that reads a cookie, `Authorization`, `X-Forwarded-Host` or `X-Forwarded-Proto`. A function that names the visitor in `Vary` (`Cookie`, `Authorization`, `X-Forwarded-Host` or `*`), or that sets the header in one branch only, passes. `Vary: Accept-Encoding` tells no visitors apart. A visitor who is read in another function isn't seen here.
