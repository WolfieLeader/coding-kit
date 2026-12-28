# token-check

Verify every JWT signature and expiration, and set `exp` when signing.

**Severity:** 🔴 Critical · **Stack:** Security · **Runs:** Outside tests

## Why

The payload of a JWT is plain base64 text that anyone can forge. Only verifying the signature with `jsonwebtoken::decode` and `Validation` proves who issued it, and `exp` stops a stolen token from working forever.

## ❌ Bad

```rust
use jsonwebtoken::Error;

pub fn user_of(token: &str) -> Result<String, Error> {
    let data = jsonwebtoken::dangerous::insecure_decode::<Claims>(token)?;
    Ok(data.claims.sub)
}
```

```rust
use jsonwebtoken::{Algorithm, EncodingKey, Error, Header};

pub fn issue(user_id: String, key: &EncodingKey) -> Result<String, Error> {
    jsonwebtoken::encode(&Header::new(Algorithm::HS256), &Claims { sub: user_id }, key)
}
```

## ✅ Good

```rust
use jsonwebtoken::{Algorithm, DecodingKey, EncodingKey, Error, Header, Validation};

pub fn issue(user_id: String, exp: usize, key: &EncodingKey) -> Result<String, Error> {
    jsonwebtoken::encode(
        &Header::new(Algorithm::HS256),
        &Claims { sub: user_id, exp },
        key,
    )
}

pub fn user_of(token: &str, key: &DecodingKey) -> Result<String, Error> {
    let data = jsonwebtoken::decode::<Claims>(token, key, &Validation::new(Algorithm::HS256))?;
    Ok(data.claims.sub)
}
```

## Details

Reports `jsonwebtoken::dangerous::insecure_decode`, `Validation::insecure_disable_signature_validation()`, `validation.validate_exp = false`, `validation.validate_aud = false`, and `jsonwebtoken::encode` with claims missing an `exp` field.

Unverified decoding to look up the signing key when the same function then calls `jsonwebtoken::decode` on the same token is left out, as are functions explicitly named `unverified`/`insecure` and test code.
