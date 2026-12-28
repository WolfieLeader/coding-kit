# session-cookie

Set `HttpOnly`, `Secure` and `SameSite` on a cookie that signs someone in.

**Severity:** 🟠 High · **Stack:** cookie, axum, actix-web · **Runs:** Outside tests

## Why

Without `HttpOnly` a script on the page can read the session. Without `Secure` it travels over plain HTTP, and without `SameSite` other sites can send it along with their requests.

## ❌ Bad

```rust
use axum_extra::extract::cookie::{Cookie, CookieJar};

fn sign_in(jar: CookieJar, id: String) -> CookieJar {
    jar.add(Cookie::new("session", id))
}
```

## ✅ Good

```rust
use axum_extra::extract::cookie::{Cookie, CookieJar, SameSite};

fn sign_in(jar: CookieJar, id: String) -> CookieJar {
    jar.add(
        Cookie::build(("session", id))
            .path("/")
            .http_only(true)
            .secure(true)
            .same_site(SameSite::Lax),
    )
}
```

## Details

A cookie of `Cookie::build` or `Cookie::new` without `http_only(true)`, `secure(true)` or a `same_site`, when its name signs someone in: `session`, `sid`, `auth`, `jwt`, `access_token`, `remember_me`. The crate turns none of them on by itself. The name can be a text, a constant of the file, or the name of a variable. Calls such as `cookie.set_secure(true)` on the same variable count too. A `Set-Cookie` header that is written as a text is read the same way.

It passes when a flag is worked out (`secure(!is_local)`), and with `SameSite::None` beside `secure(true)`, which a page in another site's frame needs. So do a cookie that is taken away (`removal()`, a `max_age` of zero, no value), a CSRF token, which a page has to read, and a name that only says something about a sign-in, such as `last_login_method`. The rule doesn't see flags that another function sets.
