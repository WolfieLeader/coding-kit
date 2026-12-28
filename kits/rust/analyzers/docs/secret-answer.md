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

Reports passwords, password hashes, private keys and signing secrets in `Json(json!({...}))` or `Json(struct_with_password)`, as well as bare secrets returned via `Response::new(...)` or `Html(...)`.

Token-issuing endpoints returning named tokens (`grant`, `login`, or JSON with `"token_type"`), CSRF tokens meant for the page (`csrf_token`), struct fields annotated with `#[serde(skip)]`, and test code are left out.
