# secret-compare

Compare secrets in constant time with `subtle::ConstantTimeEq`.

**Severity:** 🟠 High · **Stack:** Security · **Runs:** Outside tests

## Why

`==`, `!=` and `.contains()` stop at the first byte that differs, so the time they take tells an attacker how much of a guess matched. `subtle::ConstantTimeEq` takes the same time for any equal-length inputs.

## ❌ Bad

```rust
pub fn allowed(api_key: &str, stored: &str) -> bool {
    api_key == stored
}
```

```rust
use hmac::Hmac;
use sha2::Sha256;

pub fn verify(body: &[u8], key: &[u8], header: &str) -> bool {
    let Ok(mut mac) = Hmac::<Sha256>::new_from_slice(key) else {
        return false;
    };
    mac.update(body);
    let expected = hex::encode(mac.finalize());
    header == expected
}
```

## ✅ Good

```rust
use subtle::ConstantTimeEq as _;

pub fn allowed(api_key: &[u8], stored: &[u8]) -> bool {
    bool::from(api_key.ct_eq(stored))
}
```

```rust
pub fn missing(token: Option<&str>) -> bool {
    token.is_none() || token == Some("")
}
```

## Details

Reports `==`, `!=`, `.contains()` and `match` guards comparing secrets, passwords, password/PIN/OTP hashes, one-time login codes, private/access keys or computed HMAC values.

Leaves out `None`/empty checks, enum variants (`TokenType::AccessToken`), magic-byte file signatures, `HashSet`/`BTreeSet` lookups, pagination cursors (`next_page_token`), split text words, same-form password confirmations (`password1 == password2`, `form.password == form.password_confirm`), stored-vs-stored token rotation checks (`row.token != current.token`) and test code.
