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
fn verify_signature(signature: &[u8], body: &[u8]) -> bool {
    signature.starts_with(b"v1=") && body.len() > 3
}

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

Reports a call that stands alone in a statement, when the file shows that it answers something:

- `ct_eq` and `constant_time_eq`, also inside `bool::from(...)`
- a function of the same file, or a `self.` method, named like a check (`verify_…`, `check_…`, `validate_…`, `is_…`), that returns a `bool`, `Choice`, `Option` or `Result`
- any call named `is_…`, `has_…` or `can_…`
- `verify(token).ok();`, which hides from the compiler that nobody reads the error

A check that returns nothing passes, and so do `verify(token)?`, `let _ = ...`, a `verify_token(token);` whose body is in another file, and test code.
