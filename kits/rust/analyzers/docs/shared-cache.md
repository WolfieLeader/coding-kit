# shared-cache

Don't let a shared cache keep an answer that was made for one visitor.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Outside tests

## Why

A cache in front of your server looks at the address alone. With `Cache-Control: public` on `/me`, the first visitor's page is kept, and the next one gets it: name, mail address and all.

## ❌ Bad

```rust
use axum::response::IntoResponse;
use axum_extra::extract::cookie::CookieJar;

async fn me(jar: CookieJar) -> impl IntoResponse {
    let page = page_of(jar.get("session"));
    ([("cache-control", "public, max-age=300")], page)
}
```

## ✅ Good

```rust
use axum::response::IntoResponse;
use axum_extra::extract::cookie::CookieJar;

async fn me(jar: CookieJar) -> impl IntoResponse {
    let page = page_of(jar.get("session"));
    ([("cache-control", "private, no-store")], page)
}
```

```rust
use axum::response::IntoResponse;

async fn logo() -> impl IntoResponse {
    ([("cache-control", "public, max-age=31536000, immutable")], LOGO)
}
```

## Details

`Cache-Control` with `public` or `s-maxage`, or the header of one cache (`CDN-Cache-Control`, `Cloudflare-CDN-Cache-Control`, `Surrogate-Control`) with one of those or `max-age`, in a function that knows who the visitor is. It reads the `Cookie` or `Authorization` header, or a header that a proxy sets: `X-Forwarded-Host`, `X-Forwarded-Proto` or `X-Forwarded-Scheme` (not in the condition of an `if`, as in `if scheme == "http" { return redirect }`), or `req.cookie("...")`, sets a cookie, or is a handler with an extractor for it: `CookieJar`, `Session`, `AuthUser`, `Extension<CurrentUser>`. A `User` in `State`, `Json` or `Path` is no visitor, and neither is a `&User`.

It passes when `Vary` names the visitor (`Cookie`, `Authorization`, one of the headers above or `*`; `Accept-Encoding` doesn't tell visitors apart), when the header is set in a branch that only strangers reach or after everyone who is signed in has left, and when a later line makes the answer `private`. `s-maxage=0` keeps nothing. The rule doesn't see a visitor who is read in another function, or a header that a layer sets.
