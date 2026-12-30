# known-origin

Compare the whole origin, and answer only the sites that you know.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Outside tests

## Why

`origin.ends_with("example.com")` is also true for `https://evil-example.com`, which anyone can register. And an answer that repeats whatever `Origin` it was sent, with credentials, lets every page on the web read it with your visitor's cookie.

## ❌ Bad

```rust
fn is_ours(origin: &str) -> bool {
    origin.ends_with("example.com")
}
```

```rust
use tower_http::cors::{AllowOrigin, CorsLayer};

fn cors() -> CorsLayer {
    CorsLayer::new().allow_origin(AllowOrigin::mirror_request()).allow_credentials(true)
}
```

## ✅ Good

```rust
const ORIGINS: [&str; 2] = ["https://example.com", "https://app.example.com"];

fn is_ours(origin: &str) -> bool {
    ORIGINS.contains(&origin)
}
```

```rust
use url::Url;

fn is_ours(origin: &str) -> bool {
    Url::parse(origin).is_ok_and(|url| {
        url.scheme() == "https" && url.host_str().is_some_and(|host| host.ends_with(".example.com"))
    })
}
```

## Details

**A part of a name.** `ends_with`, `starts_with`, `contains` and `find` on something named `origin` or `referer`, or read from that header, and `ends_with` on a `host`, `hostname`, `domain` or `host_str()`, with a text that leaves room for another site. So `http://localhost` is reported, because `http://localhost.evil.example` starts with it. `.example.com` with its dot passes at the end, and `https://example.com/` and `http://localhost:` pass at the start. `host.contains("youtube.com")` passes, because it mostly picks a player.

**A pattern.** `is_match` on the same names, when the pattern has no end, starts with the name itself, or has `.*` right before it: `^https://.*example\.com$`. The pattern has to be in the same file.

**An answer for everyone.** `Access-Control-Allow-Origin` set to the request's own `Origin` beside `Access-Control-Allow-Credentials`, on lines that run without a check. The same as options: `AllowOrigin::mirror_request()` with `allow_credentials(true)`, in one chain or through a variable, and `CorsLayer::very_permissive()` of tower-http, and `allow_any_origin()` with `supports_credentials()`, and `Cors::permissive()` of actix-cors. `CorsLayer::permissive()` passes, because it sends no credentials.
