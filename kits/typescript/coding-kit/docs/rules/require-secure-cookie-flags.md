# require-secure-cookie-flags

Set `HttpOnly`, `Secure` and `SameSite` on every cookie the server sends.

**Severity:** 🟠 High · **Stack:** Security, Hono, Effect, Astro · **Runs:** Backend (prod)

## Why

Without them a script can read the cookie, it travels over plain HTTP, and other sites can send it along with their requests.

## ❌ Bad

```ts
setCookie(c, "sid", session);
```

```ts
import { Cookies } from "effect/http";

const cookie = Cookies.makeCookie("sid", session, { secure: true });
```

## ✅ Good

```ts
setCookie(c, "sid", session, { httpOnly: true, secure: true, sameSite: "Lax" });
```

```ts
import { Cookies } from "effect/http";

const cookie = Cookies.makeCookie("sid", session, { httpOnly: true, secure: true, sameSite: "lax" });
```

## Details

Require `HttpOnly`, `Secure`, and `SameSite` on `Set-Cookie` headers, `setCookie()` calls, Astro's `Astro.cookies.set` / `context.cookies.set` and Effect's `Cookies.makeCookie`/`set`/`setAll` and `HttpServerResponse.setCookie`/`setCookies` (allows `httpOnly: false` with `secure: true` + `sameSite` on a cookie that page scripts must read, such as a CSRF token, and not on one that signs someone in). A cookie whose whole value is written in the code (`locale=en`), or that holds a visitor's choice by its name (`theme`, `sidebar_state`), passes, unless its name signs someone in.
