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

Reads `jsonwebtoken`, and reports:

- `insecure_decode` under each of its names, and `insecure_disable_signature_validation()`
- `validate_exp` or `validate_aud` set to `false`, and a `required_spec_claims` without `exp`
- `Validation::new(header.alg)`, where the token itself names the algorithm, also through a variable, unless it runs only for one that you take: after `if !ALLOWED.contains(&header.alg) { return ... }`, or in the `match` arm of `Algorithm::RS256`. A comparison that only logs, and one that refuses a single algorithm, change nothing
- an `encode` whose claims have no `exp`, also when they come from `Claims::new(...)`

These pass: reading a token first to find its key, when the same function then verifies it; a function or file whose name says `unverified` or `insecure`; claims with a `#[serde(flatten)]` field; and test code.
