# safe-logs

Keep secrets, raw headers, raw URLs and request bodies out of logs.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Outside tests

## Why

Logs are copied, retained and read by more people than the database. Logging request headers, a raw URI query, a request body, `std::env::vars()` or a secret field puts working credentials into log storage.

## ❌ Bad

```rust
pub fn login(password: &str) {
    tracing::info!(password, "login");
}
```

```rust
pub fn sent(otp_code: &str) {
    tracing::info!("sent {otp_code}");
}
```

## ✅ Good

```rust
use http::Request;

pub fn seen(req: &Request<()>, status: u16) {
    tracing::info!(path = req.uri().path(), status, "request");
}
```

```rust
pub fn login() {
    tracing::info!(password = "[redacted]", max_tokens = 4096_usize, "login");
}
```

## Details

Reads the macros of `tracing` and `log`, and `println!`, `eprintln!` and `dbg!` outside command-line programs. It looks in the text, its values, nested `format!` calls and structured fields, and reports:

- secrets, tokens, the hash of a password or a PIN, one-time codes and private keys, also with the form or the source after them (`token_bytes`, `token_from_env`), also through `expose_secret()` and `env::var("API_KEY")`
- all headers, or one such as `authorization` or `cookie`
- a whole URI with its query, a request body, or `std::env::vars()`
- a whole request, `Parts`, `OriginalUri` or `RawQuery` of a web framework, known by its type whatever its name is
- an argument that `#[tracing::instrument]` writes on the span: a secret text, headers, a cookie jar or a request that no `skip(...)`, `skip_all` or field of the same name leaves out

These pass: a masked or hashed value (`hash_token(token)`), a fact about it (`token.len()`, `token.is_some()`, `max_tokens`, `key_id`), `req.uri().path()`, a parameter typed `SecretString`, headers after `remove(AUTHORIZATION)` and `remove(COOKIE)` on every way to the log line, and test code. A piece of a secret passes up to 8 characters (`&key[..4]`), and `&key[..]` or `&key[1..]` is the secret itself.
