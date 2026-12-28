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

The flags are missing in `base` too.

```ts
const base = { path: "/", maxAge: 3600 };
setCookie(c, "sid", session, { ...base });
```

```ts
import { serialize } from "cookie";

c.header("Set-Cookie", serialize("sid", session, { path: "/" }));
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

Options from a const of the same file are read, also when they are spread (`{ ...base }`), and so is the `serialize(…)` of `cookie` and `hono/utils/cookie` and the `generateCookie(…)` of `hono/cookie` in a `Set-Cookie` header. The `serialize` of another library or of your own passes, because it may set the flags itself. So do a spread that the rule can't see, and an object that the file changes later: `Object.assign(base, flags)`.

In Next.js, `(await cookies()).set(…)`, `jar.set(…)` after `const jar = await cookies()` and `response.cookies.set(…)` are read when the cookie's name signs someone in (`session`, `auth-token`). A call that takes the cookie away needs no flags: an empty value there, and `maxAge: 0`, a negative `maxAge` or `expires: new Date(0)` anywhere.
