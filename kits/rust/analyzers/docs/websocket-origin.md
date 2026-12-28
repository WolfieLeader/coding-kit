# websocket-origin

Check where a page came from before you accept its WebSocket.

**Severity:** 🟠 High · **Stack:** axum, actix-web · **Runs:** Outside tests

## Why

CORS doesn't cover WebSockets. Without a check of `Origin`, any page can open one with your visitor's cookie, and read and write as them.

## ❌ Bad

```rust
use axum::extract::ws::WebSocketUpgrade;
use axum::response::Response;
use axum_extra::extract::cookie::CookieJar;

async fn socket(jar: CookieJar, ws: WebSocketUpgrade) -> Response {
    let user = user_of(jar.get("session"));
    ws.on_upgrade(move |socket| talk(socket, user))
}
```

## ✅ Good

```rust
use axum::extract::ws::WebSocketUpgrade;
use axum::http::{HeaderMap, StatusCode};
use axum::response::Response;
use axum_extra::extract::cookie::CookieJar;

async fn socket(headers: HeaderMap, jar: CookieJar, ws: WebSocketUpgrade) -> Result<Response, StatusCode> {
    if headers.get("origin").is_none_or(|origin| origin != "https://app.example.com") {
        return Err(StatusCode::FORBIDDEN);
    }
    let user = user_of(jar.get("session"));
    Ok(ws.on_upgrade(move |socket| talk(socket, user)))
}
```

## Details

A function that opens a WebSocket, `ws.on_upgrade(...)` of axum or `actix_ws::handle` and `ws::start` of actix-web, and signs the visitor in by a cookie. It reads the `Cookie` header or `req.cookie("...")`, or has an extractor for it: `CookieJar`, `Session`, `AuthUser`. An `Authorization` header passes, because a page can't make a browser send one with a WebSocket.

It passes when the function compares the `Origin` header before that, or calls something that is named for it: `check_origin(&headers)?`, also as an extractor such as `SameOrigin`. A function of the same file is read, so one that always says yes doesn't count, and neither does a line that only logs the origin. A middleware of the same file that compares it counts for every socket. `CorsLayer` doesn't, because browsers don't apply CORS to a WebSocket.
