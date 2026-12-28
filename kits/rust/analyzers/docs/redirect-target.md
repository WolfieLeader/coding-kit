# redirect-target

Redirect only to a path you wrote, or to an address you checked.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Outside tests

## Why

A link to our own login page with `?next=https://evil.example` ends on another site, with our name on the way in. There it asks for the password again.

## ❌ Bad

```rust
use axum::extract::Query;
use axum::response::Redirect;

async fn done(Query(q): Query<Back>) -> Redirect {
    Redirect::to(&q.next)
}
```

## ✅ Good

```rust
use axum::extract::Query;
use axum::response::Redirect;

const PAGES: [&str; 2] = ["/orders", "/settings"];

async fn done(Query(q): Query<Back>) -> Redirect {
    if PAGES.contains(&q.next.as_str()) {
        return Redirect::to(&q.next);
    }
    Redirect::to("/")
}
```

For any page of your own site, join the address to yours and compare the host.

```rust
use axum::extract::Query;
use axum::response::Redirect;
use url::Url;

async fn done(Query(q): Query<Back>) -> Result<Redirect, Error> {
    let target = Url::parse("https://app.example.com/")?.join(&q.next)?;
    if target.host_str() != Some("app.example.com") {
        return Ok(Redirect::to("/"));
    }
    Ok(Redirect::to(target.as_str()))
}
```

## Details

A part of a request in a function of a `Redirect`, such as axum's `Redirect::to` and actix-web's `web::Redirect::new`, and in a `Location` header: in a tuple, in `headers.insert` or in a builder. What counts as a request, and how the rule follows it, is as in [code-from-input](code-from-input.md).

It passes when the start is fixed: `format!("https://app.example.com/{path}")` or `format!("/users/{name}")`. Without the slash after the host it doesn't, because `https://app.example.com` and `.evil.example` make another site. It also passes on the lines that run only after a check: against a list, of the parsed `host_str()`, of the start `https://app.example.com/`, or by a function such as `is_safe_link(&next)`. When that function is in the same file, the rule reads it, and one that only looks for slashes doesn't count. Neither does `path.starts_with('/')`: `//evil.example` starts with one too.

The `Referer` header passes, because a link can't write it.
