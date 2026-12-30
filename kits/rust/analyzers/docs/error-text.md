# error-text

Log a server error, and don't send its text.

**Severity:** 🟡 Medium · **Stack:** axum, actix-web, http · **Runs:** Outside tests

## Why

The text of an internal error can name hosts, users, file paths and SQL, and it goes to whoever asked.

## ❌ Bad

```rust
use axum::http::StatusCode;

async fn orders(db: Db) -> Result<String, (StatusCode, String)> {
    db.orders()
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))
}
```

```rust
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};

struct AppError(anyhow::Error);

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        (StatusCode::INTERNAL_SERVER_ERROR, format!("failed: {}", self.0)).into_response()
    }
}
```

## ✅ Good

```rust
use axum::http::StatusCode;

async fn orders(db: Db) -> Result<String, (StatusCode, &'static str)> {
    db.orders().await.map_err(|e| {
        tracing::error!("orders failed: {e}");
        (StatusCode::INTERNAL_SERVER_ERROR, "Try again later.")
    })
}
```

```rust
use axum::http::StatusCode;

fn age(text: &str) -> Result<u8, (StatusCode, String)> {
    text.parse::<u8>()
        .map_err(|e| (StatusCode::BAD_REQUEST, e.to_string()))
}
```

## Details

An error's text in an answer with a status of 500 to 599 that is written in the code: a tuple that starts with the `StatusCode`, `Response::builder().status(500).body(text)`, `HttpResponse::InternalServerError().body(text)`, and actix-web's `ErrorInternalServerError(e)`, which sends the text of `e`. The text can be `e.to_string()`, `format!("{e:?}")`, `e.message`, or a text that one of them is pasted into, also in a `json!`, in a struct or through a variable.

The error is the one of an `Err(e)`, of a closure in `map_err`, `unwrap_or_else` or `or_else`, a parameter whose type is an error (`sqlx::Error`, `BoxError`, `impl Error`), or one of these in a field of your own type: `self.0` of `struct AppError(anyhow::Error)`. `self.to_string()` and `{self}` count when the text of your type passes such a field on, by `#[error(transparent)]`, `#[error("failed: {0}")]` or its own `Display`. In a `match self`, only the variants of that arm count. The status can be in a variable, `let status = StatusCode::INTERNAL_SERVER_ERROR;`.

It passes with a status of 400 to 499, which is about the caller's own mistake, and with one that is known only at run time. So do `e.code()`, an answer inside `if state.debug` or `if cfg!(debug_assertions)`, and an error of the project when its type is written down, because its message is ours. The error of `Response::builder()....body(page)`, of `HeaderValue::from_str(name)` and of `from_request_parts` passes too, because it always has the same text or is about the request. The rule doesn't see a type of your own that is in another file.
