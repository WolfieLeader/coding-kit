# secret-answer

Never send a password, its hash or a bare secret in an HTTP response.

**Severity:** 🔴 Critical · **Stack:** Security · **Runs:** Outside tests

## Why

A password or its hash never belongs in a response: anyone who sees it can test guesses offline. Sending a bare token or API key as a plain response body is usually leftover debug code.

## ❌ Bad

```rust
use axum::Json;
use serde_json::{Value, json};

pub fn me(password_hash: &str) -> Json<Value> {
    Json(json!({ "password_hash": password_hash }))
}
```

```rust
use http::Response;

pub fn token(access_token: String) -> Response<String> {
    Response::new(access_token)
}
```

## ✅ Good

```rust
use axum::Json;
use serde_json::{Value, json};

pub fn me(id: &str, name: &str) -> Json<Value> {
    Json(json!({ "id": id, "name": name }))
}
```

```rust
use axum::Json;
use serde_json::{Value, json};

pub fn grant(access_token: &str) -> Json<Value> {
    Json(json!({ "access_token": access_token, "token_type": "Bearer" }))
}
```

## Details

Reads `Json(...)`, `Html(...)`, `Response::new(...)`, and the `json` and `body` of an `HttpResponse`. In JSON it reports a password, its hash, a private key, a reset token, a cookie and the `authorization` header, in a `json!` or in a struct of the same file that `serde` writes out. In a text or HTML body it reports any secret, and in both the whole environment.

These pass:

- a token or API key under its own name in JSON, because its owner may ask for it
- a field with `#[serde(skip)]` or `#[serde(skip_serializing)]`, but not `skip_serializing_if`
- a private key beside its public key, or one that the file says is encrypted
- a CSRF token, a message about a field (`"password": "is too short"`) and test code
