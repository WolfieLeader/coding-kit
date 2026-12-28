# check-answer

Read the answer of every security check before going on.

**Severity:** 🔴 Critical · **Stack:** Security · **Runs:** Outside tests

## Why

`unused_must_use` does not catch a discarded plain `bool` or `subtle::Choice`. Alone on its line with a semicolon, a signature or constant-time check compares two values and changes nothing.

## ❌ Bad

```rust
use subtle::ConstantTimeEq as _;

pub fn handle(sent: &[u8], wanted: &[u8], ship: fn()) {
    sent.ct_eq(wanted);
    ship();
}
```

```rust
pub fn handle(signature: &[u8], body: &[u8], ship: fn()) {
    verify_signature(signature, body);
    ship();
}
```

## ✅ Good

```rust
use subtle::ConstantTimeEq as _;

pub fn handle(sent: &[u8], wanted: &[u8], ship: fn()) {
    if !bool::from(sent.ct_eq(wanted)) {
        return;
    }
    ship();
}
```

```rust
use subtle::ConstantTimeEq as _;

pub fn is_ours(sent: &[u8], wanted: &[u8]) -> bool {
    bool::from(sent.ct_eq(wanted))
}
```

## Details

Reports semicolon-terminated expression statements that discard the result of `ct_eq`, `constant_time_eq`, `is_valid`, or calls starting with `verify_`, `check_`, `is_valid_` or `validate_` (including through `bool::from(...)`). Calls ending with `?` (such as `Result<(), Error>` verifiers) and test code are left out.
