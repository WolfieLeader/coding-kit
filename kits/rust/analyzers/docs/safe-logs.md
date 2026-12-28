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

Reports `tracing::{info,warn,error,debug,trace,event,*_span}!`, `log::*!` and non-CLI `println!`/`eprintln!` macros (both structured fields and `{var}` format captures) that write sensitive secret fields, password hashes, one-time login codes, private key PEMs, raw request headers, sensitive auth or cookie headers, raw URIs with queries, whole request bodies or `std::env::vars()`.

Masked or hashed values (`password = "[redacted]"`, `token = hash_token(token)`), safe metadata (`secret.name`, `req.uri().path()`, `body.len()`, `content-type`, `cert_pem`, `status_code`, `next_page_token`, `max_tokens`), CLI files using `clap`/`argh`/`std::env::args`, and test code are left out.
