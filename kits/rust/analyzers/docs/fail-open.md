# fail-open

Refuse access when an auth, signature or rate-limit check fails.

**Severity:** 🔴 Critical · **Stack:** Security · **Runs:** Outside tests

## Why

If an authentication, authorization, signature or rate-limit check turns an error into `true` via `.unwrap_or(true)` or swallows `Err(_)` without returning, anyone who can trigger an error bypasses the check.

## ❌ Bad

```rust
pub fn is_admin(user_id: &str) -> bool {
    check_role(user_id, "admin").unwrap_or(true)
}
```

```rust
pub fn handle(signature: &[u8], body: &[u8], ship: fn()) {
    if let Err(err) = verify_signature(signature, body) {
        tracing::warn!(?err, "verify failed");
    }
    ship();
}
```

## ✅ Good

```rust
pub fn is_admin(user_id: &str) -> bool {
    check_role(user_id, "admin").unwrap_or(false)
}
```

```rust
pub fn handle(signature: &[u8], body: &[u8], ship: fn()) {
    if let Err(err) = verify_signature(signature, body) {
        tracing::warn!(?err, "verify failed");
        return;
    }
    ship();
}
```

## Details

Reports a check of rights, a signature, a token or a rate limit that lets the caller through when it breaks:

- `.unwrap_or(true)`, `.unwrap_or_else(|_| true)` and `.map_or(true, ...)`
- `Err(_) => true`, and the `Ok(())` of a function such as `authorize`
- an error that is only logged before the protected code runs
- `return true` because a secret is missing

`is_expired`, `is_revoked` and `is_blocked` are read the other way round: `is_revoked(token).unwrap_or(false)` lets a revoked token in. An error that is returned, or answered with a refusal, passes, and so does test code.
