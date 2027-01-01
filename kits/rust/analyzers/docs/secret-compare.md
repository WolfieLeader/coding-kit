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

Reports `==`, `!=`, `.eq()`, `.contains()`, `.any(|key| key == given)` and `match` guards on a password, token, API key, signature, one-time code or computed HMAC, also when it comes from a header, the environment, or a list such as `keys.split(',')`. The name has to end in the secret. After it may come a number (`token2`), its form, what holds it or which one of two it is (`token_bytes`, `secret_hex`, `token_buf`, `secret_previous`), and where it is from (`token_from_env`). Codes that sign someone in count, such as `otp`, `user_pin`, `mfa_code` and `backup_code`, and so does the hash of a password, a PIN or a signature.

These pass, because nobody can guess with them:

- `None`, an empty text and a length
- a Diesel or SeaORM query, a lookup in a `HashSet`, and the `eq` of a `PartialEq`
- the place of a secret that the environment or the settings name, `args.token_file`
- a name that is no secret: `token_type`, `key_id`, `next_page_token`, or the `token` of a lexer
- a password typed twice, and two stored values (`row.token != current.token`)
- a command-line program and test code
