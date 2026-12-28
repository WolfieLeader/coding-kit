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

Reports `.unwrap_or(true)`, `.unwrap_or_else(|_| true)`, `.map_or(true, ...)`, `Err(_) => true` and non-diverging `if let Err(_) = verify_...(...)` handlers on auth, permission, signature or rate-limit checks. Negated checks (`is_token_expired`, `is_revoked`, `is_denied`), where returning `true` fails closed, and test code are left out.
