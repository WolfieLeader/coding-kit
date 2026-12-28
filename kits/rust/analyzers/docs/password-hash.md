# password-hash

Hash passwords with Argon2, scrypt, bcrypt or PBKDF2, not SHA-256.

**Severity:** 🔴 Critical · **Stack:** Security · **Runs:** Outside tests

## Why

Fast cryptographic hashes like SHA-256 and BLAKE3 are designed for throughput. With a leaked database table, one graphics card can try billions of passwords a second against them.

## ❌ Bad

```rust
use sha2::Sha256;

pub fn hash_password(password: &str) -> [u8; 32] {
    Sha256::digest(password.as_bytes())
}
```

```rust
pub fn hash_pin(user_pin: &str) -> blake3::Hash {
    blake3::hash(user_pin.as_bytes())
}
```

## ✅ Good

```rust
use argon2::{Argon2, Error};

pub fn hash_password(password: &str, salt: &str) -> Result<String, Error> {
    Argon2::default().hash_password(password.as_bytes(), salt)
}
```

```rust
use sha2::Sha256;

pub fn hash_token(token: &str) -> [u8; 32] {
    Sha256::digest(token.as_bytes())
}
```

## Details

Reports hashing a password, passphrase or PIN with fast hashes (`Sha256`, `Sha512`, `Sha3_*`, `Blake2b`, `Blake2s`, `blake3::hash`, `Sha1`, `Md5`, incremental `Hasher::update`). Hashing high-entropy tokens, pre-hashing inside a function that passes the digest into a slow KDF, database connection passwords (`db_password`), and test code are left out.
